import textToSpeech, { protos } from "@google-cloud/text-to-speech";
import { GoogleGenAI } from "@google/genai";
import { speechSpans, type LanguageId, type LessonSegment, type SpeakerNames } from "@resolingo/shared";
import { logger } from "firebase-functions";
import {
  DEFAULT_GEMINI_TTS_LITE_MODEL,
  DEFAULT_GEMINI_TTS_MODEL,
  GEMINI_TTS_LITE_MODEL,
  GEMINI_TTS_LOCATION,
  GEMINI_TTS_MODEL,
  TTS_VOICE_TIER,
} from "./config.js";
import { bucket } from "./firebase.js";
import { vertexProjectId } from "./gemini.js";
import {
  cloudCachePath,
  cloudLanguageCode,
  cloudSynthesis,
  concatPcm16,
  geminiFallbackFields,
  geminiSpeechRequest,
  pcmDurationMs,
  pcmPayload,
  pcmWithTrailingSilence,
  maxSpokenMs,
  renderLessonAudio,
  sceneChunks,
  sceneSpeechRequest,
  ttsModelChain,
  lineTtsTier,
  wrapPcm16AsWav,
  type LessonSpeaker,
  type SceneChunk,
  type TtsTier,
} from "./speech.js";
import { sharedInFlight } from "./concurrency.js";
import { assignRoleVoices, voiceTierFromEnv, voiceTierOf, type ListedVoice, type RoleVoiceAssignment } from "./voices.js";

const cloudClient = new textToSpeech.TextToSpeechClient();
const voiceCache = new Map<string, RoleVoiceAssignment>();
let geminiClient: GoogleGenAI | undefined;

function speechClient(): GoogleGenAI {
  geminiClient ??= new GoogleGenAI({
    vertexai: true,
    project: vertexProjectId(),
    location: configured(GEMINI_TTS_LOCATION.value(), "global"),
  });
  return geminiClient;
}

function configured(value: string, fallback: string): string {
  const trimmed = value.trim();
  return trimmed || fallback;
}

function flashModel(): string {
  return configured(GEMINI_TTS_MODEL.value(), DEFAULT_GEMINI_TTS_MODEL);
}

function modelsFor(tier: TtsTier): string[] {
  return ttsModelChain(tier, flashModel(), configured(GEMINI_TTS_LITE_MODEL.value(), DEFAULT_GEMINI_TTS_LITE_MODEL));
}

function listedGender(value: unknown): ListedVoice["gender"] {
  const text = String(value ?? "").toUpperCase();
  if (text.includes("FEMALE")) return "FEMALE";
  if (text.includes("MALE")) return "MALE";
  return "NEUTRAL";
}

async function voicesFor(language: LanguageId): Promise<RoleVoiceAssignment> {
  const tier = voiceTierFromEnv(TTS_VOICE_TIER.value());
  const languageCode = cloudLanguageCode(language);
  const cacheKey = `${tier}:${languageCode}`;
  const cached = voiceCache.get(cacheKey);
  if (cached) return cached;
  const [response] = await cloudClient.listVoices({ languageCode });
  const listed = (response.voices ?? []).flatMap((voice): ListedVoice[] => {
    if (!voice.name || !voiceTierOf(voice.name)) return [];
    return [{ name: voice.name, gender: listedGender(voice.ssmlGender) }];
  });
  const selected = assignRoleVoices(listed, tier);
  if (!selected.teacher) throw new Error(`TTS_VOICE_UNAVAILABLE:${language}`);
  voiceCache.set(cacheKey, selected);
  return selected;
}

type CachedAudio = { durationMs: number };

// More concurrent renders meet more 429s. A short backoff keeps the line on Gemini
// instead of handing it to the next model or the old Cloud TTS voice.
const GEMINI_ATTEMPTS = 3;
const GEMINI_RETRY_MS = [600, 1_500];

function isNotFound(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === 404;
}

/** One Storage call per lookup: a missing file answers 404, so there is no separate exists() round trip. */
async function findCached(path: string): Promise<CachedAudio | null> {
  try {
    const [metadata] = await bucket.file(path).getMetadata();
    const durationMs = Number(metadata.metadata?.durationMs);
    return { durationMs: Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 1_000 };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

// Lines spoken more than once in a lesson render at the same moment. They share one call.
const sharedRender = sharedInFlight<{ cachePath: string; durationMs: number; extension: "wav" | "mp3"; bytes?: Buffer }>();
const sharedPcm = sharedInFlight<Buffer>();

async function saveCached(path: string, bytes: Buffer, contentType: string, durationMs: number): Promise<void> {
  await bucket.file(path).save(bytes, {
    resumable: false,
    contentType,
    metadata: {
      cacheControl: "private,max-age=31536000,immutable",
      metadata: { durationMs: String(durationMs) },
    },
  });
}

async function copyCached(from: string, to: string): Promise<void> {
  await bucket.file(from).copy(bucket.file(to));
}

function fallbackLog(input: {
  segment: LessonSegment;
  language: LanguageId;
  model: string;
  error: unknown;
}): void {
  // The opening tutor line is the one that mixes languages. A Gemini error used
  // to be replaced by Cloud TTS with the message hidden, so that clip kept the
  // old WaveNet voice while every single-language line stayed on Gemini.
  logger.warn("gemini_tts_fallback", geminiFallbackFields({
    segmentId: input.segment.id,
    kind: input.segment.kind,
    speaker: input.segment.speaker,
    language: input.language,
    delivery: input.segment.delivery ?? "warm",
    error: input.error,
  }), { model: input.model });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function httpStatusOf(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

async function geminiInline(request: { model: string; contents: ReturnType<typeof geminiSpeechRequest>["contents"]; config: ReturnType<typeof geminiSpeechRequest>["config"] }): Promise<{ data: string; mimeType?: string }> {
  let last: unknown;
  for (let attempt = 0; attempt < GEMINI_ATTEMPTS; attempt += 1) {
    try {
      const response = await speechClient().models.generateContent({
        model: request.model,
        contents: request.contents,
        config: request.config,
      });
      const parts = response.candidates?.flatMap((candidate) => candidate.content?.parts ?? []) ?? [];
      const part = parts.find((item) => item.inlineData?.data);
      const data = part?.inlineData?.data;
      if (!data) throw new Error("TTS_EMPTY_AUDIO");
      const mimeType = part?.inlineData?.mimeType;
      return mimeType ? { data, mimeType } : { data };
    } catch (error) {
      last = error;
      const status = httpStatusOf(error);
      if (attempt + 1 < GEMINI_ATTEMPTS && (status === 429 || status === 503)) {
        await delay(GEMINI_RETRY_MS[attempt]! + Math.floor(Math.random() * 400));
      }
    }
  }
  if (last instanceof Error) throw last;
  const failed = new Error("GEMINI_TTS_FAILED");
  if (last && typeof last === "object") Object.assign(failed, last);
  throw failed;
}

async function synthesizeWithGemini(input: {
  segment: LessonSegment;
  speaker: LessonSpeaker;
  language: LanguageId;
  text: string;
  delivery: LessonSegment["delivery"];
  level: string;
  targetLanguage: LanguageId;
  tier: TtsTier;
  cloud: () => Promise<{ cachePath: string; durationMs: number }>;
}): Promise<{ cachePath: string; durationMs: number; extension: "wav" | "mp3"; bytes?: Buffer }> {
  const models = modelsFor(input.tier);
  const attempt = async (index: number): Promise<{ cachePath: string; durationMs: number; extension: "wav" | "mp3"; bytes?: Buffer }> => {
    const model = models[index]!;
    const request = geminiSpeechRequest({
      model,
      speaker: input.speaker,
      language: input.language,
      text: input.text,
      delivery: input.delivery,
      level: input.level,
      targetLanguage: input.targetLanguage,
    });
    const next = index + 1 < models.length ? () => attempt(index + 1) : input.cloud;
    return sharedRender(request.cachePath, async () => {
      const rendered = await renderLessonAudio({
        request,
        maxDurationMs: maxSpokenMs(input.text, input.language),
        load: findCached,
        store: saveCached,
        cloud: next,
        onGeminiError: (error) => fallbackLog({ segment: input.segment, language: input.language, model, error }),
        synthesizeGemini: () => geminiInline(request),
      });
      return {
        cachePath: rendered.cachePath,
        durationMs: rendered.durationMs,
        extension: rendered.extension,
        ...(rendered.bytes ? { bytes: rendered.bytes } : {}),
      };
    });
  };
  return attempt(0);
}

async function voiceNameFor(speaker: LessonSpeaker, language: LanguageId): Promise<string> {
  const voices = await voicesFor(language);
  return voices[speaker];
}

export async function synthesizeTeacherFeedback(language: LanguageId, text: string, delivery: "praise" | "gentle"): Promise<string> {
  const segment = { id: "voice_feedback", kind: "narration", speaker: "teacher", language, text, delivery } as const;
  const rendered = await synthesizeWithGemini({
    segment,
    speaker: segment.speaker,
    language,
    text,
    delivery,
    level: "C1",
    targetLanguage: language,
    tier: lineTtsTier({ speaker: segment.speaker, languages: [language], targetLanguage: language, purpose: "feedback" }),
    cloud: () => synthesizeWithCloudTts({ speaker: segment.speaker, language, text, level: "C1", targetLanguage: language }),
  });
  const [audio] = await bucket.file(rendered.cachePath).download();
  return audio.toString("base64");
}

async function synthesizeWithCloudTts(input: {
  speaker: LessonSpeaker;
  language: LanguageId;
  text: string;
  level: string;
  targetLanguage: LanguageId;
}): Promise<{ cachePath: string; durationMs: number }> {
  const voiceName = await voiceNameFor(input.speaker, input.language);
  const cloud = cloudSynthesis({ language: input.language, level: input.level, pcm: false, targetLanguage: input.targetLanguage });
  const cachePath = cloudCachePath({
    voiceName,
    languageCode: cloud.languageCode,
    speakingRate: cloud.speakingRate,
    text: input.text,
    encoding: "MP3",
  });
  const cached = await findCached(cachePath);
  if (cached) return { cachePath, durationMs: cached.durationMs };
  const [response] = await cloudClient.synthesizeSpeech({
    input: { text: input.text },
    voice: { languageCode: cloud.languageCode, name: voiceName },
    audioConfig: {
      audioEncoding: protos.google.cloud.texttospeech.v1.AudioEncoding.MP3,
      speakingRate: cloud.speakingRate,
    },
  });
  if (!response.audioContent) throw new Error("TTS_EMPTY_AUDIO");
  const words = input.text.trim().split(/\s+/u).length;
  const durationMs = Math.max(1_000, Math.round((words / (150 * cloud.speakingRate)) * 60_000));
  await saveCached(cachePath, Buffer.from(response.audioContent as Uint8Array), "audio/mpeg", durationMs);
  return { cachePath, durationMs };
}

async function loadPcm(path: string): Promise<Buffer | null> {
  try {
    const [bytes] = await bucket.file(path).download();
    return pcmPayload(Buffer.from(bytes));
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function geminiPcm(input: {
  model: string;
  segment: LessonSegment;
  speaker: LessonSpeaker;
  language: LanguageId;
  text: string;
  delivery: LessonSegment["delivery"];
  level: string;
  targetLanguage: LanguageId;
}): Promise<Buffer> {
  const request = geminiSpeechRequest({
    model: input.model,
    speaker: input.speaker,
    language: input.language,
    text: input.text,
    delivery: input.delivery,
    level: input.level,
    targetLanguage: input.targetLanguage,
  });
  return sharedPcm(request.cachePath, async () => {
    const cached = await loadPcm(request.cachePath);
    if (cached && cached.length > 0) return cached;
    const inline = await geminiInline(request);
    const raw = Buffer.from(inline.data, "base64");
    if (raw.length === 0) throw new Error("TTS_EMPTY_AUDIO");
    const pcm = pcmPayload(raw);
    const wav = wrapPcm16AsWav(pcm);
    await saveCached(request.cachePath, wav, "audio/wav", pcmDurationMs(pcm.length));
    return pcm;
  });
}

async function cloudPcm(input: {
  speaker: LessonSpeaker;
  language: LanguageId;
  text: string;
  level: string;
  targetLanguage: LanguageId;
}): Promise<Buffer> {
  const voiceName = await voiceNameFor(input.speaker, input.language);
  const cloud = cloudSynthesis({ language: input.language, level: input.level, pcm: true, targetLanguage: input.targetLanguage });
  const cachePath = cloudCachePath({
    voiceName,
    languageCode: cloud.languageCode,
    speakingRate: cloud.speakingRate,
    text: input.text,
    encoding: "LINEAR16",
  });
  return sharedPcm(cachePath, async () => {
    const cached = await loadPcm(cachePath);
    if (cached && cached.length > 0) return cached;
    const [response] = await cloudClient.synthesizeSpeech({
      input: { text: input.text },
      voice: { languageCode: cloud.languageCode, name: voiceName },
      audioConfig: {
        audioEncoding: protos.google.cloud.texttospeech.v1.AudioEncoding.LINEAR16,
        sampleRateHertz: cloud.sampleRateHertz ?? 24_000,
        speakingRate: cloud.speakingRate,
      },
    });
    if (!response.audioContent) throw new Error("TTS_EMPTY_AUDIO");
    const pcm = pcmPayload(Buffer.from(response.audioContent as Uint8Array));
    await saveCached(cachePath, wrapPcm16AsWav(pcm), "audio/wav", pcmDurationMs(pcm.length));
    return pcm;
  });
}

async function spanPcm(input: {
  segment: LessonSegment;
  speaker: LessonSpeaker;
  language: LanguageId;
  text: string;
  delivery: LessonSegment["delivery"];
  level: string;
  targetLanguage: LanguageId;
  tier: TtsTier;
}): Promise<Buffer> {
  for (const model of modelsFor(input.tier)) {
    try {
      return await geminiPcm({ ...input, model });
    } catch (error) {
      fallbackLog({ segment: input.segment, language: input.language, model, error });
    }
  }
  return cloudPcm(input);
}

export async function synthesizePhrasePreview(input: {
  uid: string;
  phraseId: string;
  text: string;
  language: LanguageId;
  level: string;
}): Promise<string> {
  const segment: LessonSegment = {
    id: "preview",
    kind: "example",
    speaker: "teacher",
    delivery: "clear",
    language: input.language,
    text: input.text,
  };
  const rendered = await synthesizeWithGemini({
    segment,
    speaker: "teacher",
    language: input.language,
    text: input.text,
    delivery: "clear",
    level: input.level,
    targetLanguage: input.language,
    tier: "flash",
    cloud: () => synthesizeWithCloudTts({
      speaker: "teacher",
      language: input.language,
      text: input.text,
      level: input.level,
      targetLanguage: input.language,
    }),
  });
  const audioPath = `users/${input.uid}/phrases/${input.phraseId}/preview.${rendered.extension}`;
  await copyCached(rendered.cachePath, audioPath);
  return audioPath;
}

export async function synthesizeSegment(input: {
  uid: string;
  lessonId: string;
  level: string;
  targetLanguage: LanguageId;
  segment: LessonSegment;
}): Promise<LessonSegment> {
  const speaker = input.segment.speaker;
  const delivery = input.segment.delivery ?? "warm";
  const spans = speechSpans(input.segment.text, input.segment.language).filter((span) => /[\p{L}\p{N}]/u.test(span.text));
  const pieces = spans.length > 0 ? spans : [{ language: input.segment.language, text: input.segment.text }];
  const tier = lineTtsTier({
    speaker,
    languages: pieces.map((piece) => piece.language),
    targetLanguage: input.targetLanguage,
    purpose: "lesson",
  });
  if (pieces.length === 1) {
    const piece = pieces[0]!;
    const rendered = await synthesizeWithGemini({
      segment: input.segment,
      speaker,
      language: piece.language,
      text: piece.text,
      delivery,
      level: input.level,
      targetLanguage: input.targetLanguage,
      tier,
      cloud: () => synthesizeWithCloudTts({
        speaker,
        language: piece.language,
        text: piece.text,
        level: input.level,
        targetLanguage: input.targetLanguage,
      }),
    });
    const pauseMs = input.segment.pauseAfterMs ?? 0;
    // Every clip in a lesson must be WAV: the app joins the clips into one file, and a
    // Cloud TTS MP3 fallback among WAV clips cannot be joined. MP3 falls through below.
    if (pauseMs <= 0 && rendered.extension === "wav") {
      const audioPath = `users/${input.uid}/lessons/${input.lessonId}/segments/${input.segment.id}.${rendered.extension}`;
      await copyCached(rendered.cachePath, audioPath);
      return { ...input.segment, delivery, audioPath, durationMs: rendered.durationMs };
    }
    // A clip rendered just now comes back with its bytes; only a cache hit is downloaded.
    const cachedPcm = rendered.extension !== "wav" ? null
      : rendered.bytes ? pcmPayload(rendered.bytes) : await loadPcm(rendered.cachePath);
    const voiced = cachedPcm && cachedPcm.length > 0
      ? cachedPcm
      : await cloudPcm({ speaker, language: piece.language, text: piece.text, level: input.level, targetLanguage: input.targetLanguage });
    const pcm = pcmWithTrailingSilence(voiced, pauseMs);
    const durationMs = pcmDurationMs(pcm.length);
    const audioPath = `users/${input.uid}/lessons/${input.lessonId}/segments/${input.segment.id}.wav`;
    await saveCached(audioPath, wrapPcm16AsWav(pcm), "audio/wav", durationMs);
    return { ...input.segment, delivery, audioPath, durationMs };
  }
  const pcm = pcmWithTrailingSilence(concatPcm16(await Promise.all(pieces.map((piece) => spanPcm({
    segment: input.segment,
    speaker,
    language: piece.language,
    text: piece.text.trim(),
    delivery,
    level: input.level,
    targetLanguage: input.targetLanguage,
    tier,
  }))), 0), input.segment.pauseAfterMs ?? 0);
  const audioPath = `users/${input.uid}/lessons/${input.lessonId}/segments/${input.segment.id}.wav`;
  const durationMs = pcmDurationMs(pcm.length);
  await saveCached(audioPath, wrapPcm16AsWav(pcm), "audio/wav", durationMs);
  return { ...input.segment, delivery, audioPath, durationMs };
}

const SCENE_GAP_MS = 160;

async function cloudScene(input: {
  turns: SceneChunk[];
  level: string;
  targetLanguage: LanguageId;
}): Promise<{ cachePath: string; durationMs: number }> {
  const language = input.turns[0]!.language;
  const voices = await voicesFor(language);
  const gapMs = input.level === "A1" ? 400 : input.level === "A2" ? 300 : SCENE_GAP_MS;
  const pieces = await Promise.all(input.turns.map((turn) =>
    cloudPcm({ speaker: turn.speaker, language: turn.language, text: turn.text, level: input.level, targetLanguage: input.targetLanguage })));
  const pcm = concatPcm16(pieces, gapMs);
  const cloud = cloudSynthesis({ language, level: input.level, pcm: true });
  const cachePath = cloudCachePath({
    voiceName: `scene:${gapMs}:${voices.teacher}/${voices.speakerA}/${voices.speakerB}`,
    languageCode: cloud.languageCode,
    speakingRate: cloud.speakingRate,
    text: input.turns.map((turn) => `${turn.speaker}:${turn.text}`).join("\n"),
    encoding: "LINEAR16",
  });
  const durationMs = pcmDurationMs(pcm.length);
  await saveCached(cachePath, wrapPcm16AsWav(pcm), "audio/wav", durationMs);
  return { cachePath, durationMs };
}

async function renderChunk(input: {
  segment: LessonSegment;
  turns: SceneChunk[];
  names: SpeakerNames;
  level: string;
  targetLanguage: LanguageId;
}): Promise<{ cachePath: string; durationMs: number; extension: "wav" | "mp3"; bytes?: Buffer }> {
  // Dialogues are what the learner imitates, and Flash is Google's pick for multi-speaker scenes.
  const model = flashModel();
  const request = sceneSpeechRequest({
    model,
    turns: input.turns,
    names: input.names,
    level: input.level,
    language: input.turns[0]!.language,
    targetLanguage: input.targetLanguage,
  });
  return sharedRender(request.cachePath, () => renderLessonAudio({
    request,
    // Each turn gets its own allowance, plus a second for the change of speaker.
    maxDurationMs: input.turns.reduce((total, turn) => total + maxSpokenMs(turn.text, turn.language) + 1_000, 0),
    load: findCached,
    store: saveCached,
    onGeminiError: (error) => fallbackLog({ segment: input.segment, language: input.turns[0]!.language, model, error }),
    synthesizeGemini: () => geminiInline(request),
    cloud: () => cloudScene({ turns: input.turns, level: input.level, targetLanguage: input.targetLanguage }),
  }));
}

export async function synthesizeScene(input: {
  uid: string;
  lessonId: string;
  level: string;
  targetLanguage: LanguageId;
  segments: LessonSegment[];
  names: SpeakerNames;
}): Promise<LessonSegment[]> {
  const chunks = sceneChunks(input.segments, input.names);
  const first = input.segments[0]!;
  let audioPath: string;
  let durationMs: number;
  if (chunks.length === 1) {
    const rendered = await renderChunk({ segment: first, turns: chunks[0]!, names: input.names, level: input.level, targetLanguage: input.targetLanguage });
    audioPath = `users/${input.uid}/lessons/${input.lessonId}/segments/${first.id}.${rendered.extension}`;
    durationMs = rendered.durationMs;
    await copyCached(rendered.cachePath, audioPath);
  } else {
    // Each language chunk is its own call, so they render side by side.
    const pieces = await Promise.all(chunks.map(async (chunk) => {
      const rendered = await renderChunk({ segment: first, turns: chunk, names: input.names, level: input.level, targetLanguage: input.targetLanguage });
      const pcm = rendered.bytes && rendered.extension === "wav" ? pcmPayload(rendered.bytes) : await loadPcm(rendered.cachePath);
      if (!pcm || pcm.length === 0) throw new Error("TTS_EMPTY_AUDIO");
      return pcm;
    }));
    const pcm = concatPcm16(pieces, SCENE_GAP_MS);
    audioPath = `users/${input.uid}/lessons/${input.lessonId}/segments/${first.id}.wav`;
    durationMs = pcmDurationMs(pcm.length);
    await saveCached(audioPath, wrapPcm16AsWav(pcm), "audio/wav", durationMs);
  }
  return input.segments.map((segment, index) => ({
    ...segment,
    delivery: segment.delivery ?? "warm",
    audioPath,
    ...(index === 0 ? { durationMs } : {}),
  }));
}
