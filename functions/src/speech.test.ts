import { Modality } from "@google/genai";
import { describe, expect, it, vi } from "vitest";
import { speechSpans, type LessonSegment } from "@resolingo/shared";
import {
  cloudCachePath,
  cloudLanguageCode,
  cloudSynthesis,
  concatPcm16,
  geminiFallbackFields,
  geminiSpeechRequest,
  lessonAudioUnits,
  pcmDurationMs,
  pcmPayload,
  pcmWithTrailingSilence,
  maxSpokenMs,
  renderLessonAudio,
  roleVoices,
  sceneSpeechRequest,
  toPlayableAudio,
  ttsModelChain,
  lineTtsTier,
  ttsTierFor,
  wrapPcm16AsWav,
} from "./speech.js";

function onlyPart(request: { contents: ReturnType<typeof geminiSpeechRequest>["contents"] }) {
  expect(request.contents).toHaveLength(1);
  return request.contents[0]!.parts;
}

function style(request: { contents: ReturnType<typeof geminiSpeechRequest>["contents"] }, index = 0): string {
  return onlyPart(request)[index]!.speechMetadata.style;
}

function speechConfig(request: ReturnType<typeof geminiSpeechRequest>) {
  const config = request.config.speechConfig;
  if (!config || typeof config === "string") throw new Error("expected a speech config object");
  return config;
}

describe("Gemini speech requests", () => {
  it("uses the 3.8 Flash TTS model, a tutor voice, and a style direction", () => {
    const request = geminiSpeechRequest({
      speaker: "teacher",
      language: "de-DE",
      text: "Sehr gut.",
      delivery: "praise",
      level: "A1",
    });
    const speech = speechConfig(request);
    expect(request.model).toBe("gemini-3.8-flash-tts");
    expect(onlyPart(request)).toHaveLength(1);
    expect(onlyPart(request)[0]!.text).toBe("Sehr gut.");
    expect(onlyPart(request)[0]!.speechMetadata.speaker).toBeUndefined();
    expect(style(request)).toContain("soft, calm, and warm");
    expect(style(request)).toContain("native speaker of German");
    expect(style(request)).toContain("more slowly");
    const teaching = geminiSpeechRequest({
      speaker: "teacher",
      language: "en-US",
      text: "How would you say that? Say it out loud.",
      delivery: "curious",
      level: "A1",
      targetLanguage: "de-DE",
    });
    expect(style(teaching)).toContain("natural conversational pace");
    expect(style(teaching)).not.toContain("more slowly");
    const target = geminiSpeechRequest({
      speaker: "teacher",
      language: "de-DE",
      text: "Guten Tag.",
      delivery: "clear",
      level: "A1",
      targetLanguage: "de-DE",
    });
    expect(style(target)).toContain("more slowly");
    expect(cloudSynthesis({ language: "en-US", level: "A1", pcm: false, targetLanguage: "de-DE" }).speakingRate).toBe(1);
    expect(cloudSynthesis({ language: "de-DE", level: "A1", pcm: false, targetLanguage: "de-DE" }).speakingRate).toBe(0.78);
    expect(request.config.responseModalities).toEqual([Modality.AUDIO]);
    expect(speech.voiceConfig?.prebuiltVoiceConfig?.voiceName).toBe(roleVoices.teacher);
    expect(speech.multiSpeakerVoiceConfig).toBeUndefined();
    expect(speech.languageCode).toBe("de-de");
    expect(roleVoices).toEqual({ teacher: "Achernar", speakerA: "Puck", speakerB: "Sulafat" });
  });

  it("assigns the two dialogue voices through the native multi-speaker config", () => {
    const request = geminiSpeechRequest({
      speaker: "speakerB",
      language: "en-US",
      text: "Could we try that again?",
      delivery: "curious",
      level: "B2",
    });
    const speech = speechConfig(request);
    expect(onlyPart(request)).toEqual([
      { text: "Could we try that again?", speechMetadata: { speaker: "Anna", style: expect.stringContaining("curious") } },
    ]);
    expect(style(request)).toContain("natural conversational pace");
    const speakers = speech.multiSpeakerVoiceConfig?.speakerVoiceConfigs ?? [];
    expect(speakers.map((speaker) => speaker.speaker)).toEqual(["Lukas", "Anna"]);
    expect(speakers.map((speaker) => speaker.voiceConfig?.prebuiltVoiceConfig?.voiceName)).toEqual([
      roleVoices.speakerA,
      roleVoices.speakerB,
    ]);
    expect(speakers.map((speaker) => speaker.voiceConfig?.prebuiltVoiceConfig?.voiceName)).not.toContain(roleVoices.teacher);
    expect(speech.voiceConfig).toBeUndefined();
  });

  it("leaves a beat between speakers in a beginner dialogue", () => {
    const scene = {
      names: { teacher: "Mira", speakerA: "Lukas", speakerB: "Anna" },
      turns: [
        { speaker: "speakerA", text: "Einen Kaffee, bitte.", delivery: "warm" },
        { speaker: "speakerB", text: "Sehr gern.", delivery: "warm" },
      ] as const,
      language: "de-DE" as const,
      targetLanguage: "de-DE" as const,
    };
    const beginner = sceneSpeechRequest({ ...scene, turns: [...scene.turns], level: "A1" });
    expect(style(beginner, 0)).not.toContain("natural beat");
    expect(style(beginner, 1)).toContain("natural beat");
    expect(style(sceneSpeechRequest({ ...scene, turns: [...scene.turns], level: "C1" }), 1)).not.toContain("natural beat");
  });

  it("keeps Arabic on ar-XA for both Cloud TTS and Gemini", () => {
    expect(cloudLanguageCode("ar-EG")).toBe("ar-XA");
    const request = geminiSpeechRequest({
      speaker: "teacher",
      language: "ar-EG",
      text: "مرحبا",
      delivery: "clear",
      level: "A1",
    });
    expect(speechConfig(request).languageCode).toBe("ar-xa");
    expect(style(request)).toContain("soft and clear");
    expect(onlyPart(request)[0]!.text).toBe("مرحبا");
    expect(cloudSynthesis({ language: "ar-EG", level: "A1", pcm: true })).toMatchObject({
      languageCode: "ar-XA",
      audioEncoding: "LINEAR16",
      sampleRateHertz: 24_000,
    });
  });

  it("pronounces a target phrase in the tutor voice and a native phrase in the dialogue voice", () => {
    const teacherSpans = speechSpans("Say [[lang:de-DE]]Guten Tag[[/lang]] please.", "en-US");
    const target = teacherSpans[1]!;
    const tutor = geminiSpeechRequest({
      speaker: "teacher",
      language: target.language,
      text: target.text,
      delivery: "clear",
      level: "A1",
    });
    expect(target).toEqual({ language: "de-DE", text: "Guten Tag" });
    expect(speechConfig(tutor).languageCode).toBe("de-de");
    expect(speechConfig(tutor).voiceConfig?.prebuiltVoiceConfig?.voiceName).toBe(roleVoices.teacher);

    const speakerSpans = speechSpans("Das heißt [[lang:en-US]]please[[/lang]].", "de-DE");
    const native = speakerSpans[1]!;
    const dialogue = geminiSpeechRequest({
      speaker: "speakerA",
      language: native.language,
      text: native.text,
      delivery: "warm",
      level: "A2",
    });
    expect(native).toEqual({ language: "en-US", text: "please." });
    expect(speechConfig(dialogue).languageCode).toBe("en-us");
    expect(style(dialogue)).toContain("native speaker of English (US)");
    expect(onlyPart(dialogue)).toMatchObject([{ text: "please.", speechMetadata: { speaker: "Lukas" } }]);
    const speakers = speechConfig(dialogue).multiSpeakerVoiceConfig?.speakerVoiceConfigs ?? [];
    expect(speakers.map((speaker) => speaker.voiceConfig?.prebuiltVoiceConfig?.voiceName)).toEqual([
      roleVoices.speakerA,
      roleVoices.speakerB,
    ]);
    expect(speakers.map((speaker) => speaker.voiceConfig?.prebuiltVoiceConfig?.voiceName)).not.toContain(roleVoices.teacher);
  });

  it("speaks the opening welcome with the teacher voice and a named dialogue scene", () => {
    const segments = [
      { id: "seg_01", kind: "narration" as const, speaker: "teacher" as const, language: "en-US" as const, text: "Welcome. Today we will practice ordering coffee.", delivery: "warm" as const },
      { id: "seg_02", kind: "dialogue" as const, speaker: "speakerA" as const, language: "de-DE" as const, text: "Einen Kaffee, bitte.", delivery: "warm" as const },
      { id: "seg_03", kind: "dialogue" as const, speaker: "speakerB" as const, language: "de-DE" as const, text: "Gerne.", delivery: "playful" as const },
      { id: "seg_04", kind: "recap" as const, speaker: "teacher" as const, language: "en-US" as const, text: "You ordered a coffee.", delivery: "warm" as const },
    ] satisfies LessonSegment[];
    expect(lessonAudioUnits(segments).map((unit) => unit.kind)).toEqual(["teacher", "scene", "teacher"]);
    const paused = lessonAudioUnits([
      segments[1]!,
      { ...segments[2]!, pauseAfterMs: 5_000 },
    ]);
    expect(paused.map((unit) => unit.kind)).toEqual(["scene", "teacher"]);
    const welcome = geminiSpeechRequest({
      speaker: "teacher",
      language: "en-US",
      text: segments[0]!.text,
      delivery: "warm",
      level: "A1",
    });
    expect(onlyPart(welcome)).toEqual([
      { text: "Welcome. Today we will practice ordering coffee.", speechMetadata: { style: expect.stringMatching(/^soft, calm, and soothing, /) } },
    ]);
    expect(speechConfig(welcome).voiceConfig?.prebuiltVoiceConfig?.voiceName).toBe(roleVoices.teacher);
    expect(speechConfig(welcome).multiSpeakerVoiceConfig).toBeUndefined();
    const names = { teacher: "Mira", speakerA: "Lukas", speakerB: "Anna" };
    const scene = sceneSpeechRequest({
      turns: [
        { speaker: "speakerA", text: "Einen Kaffee, bitte.", delivery: "warm" },
        { speaker: "speakerB", text: "Gerne.", delivery: "playful" },
      ],
      names,
      level: "A1",
      language: "de-DE",
    });
    const speakers = speechConfig(scene).multiSpeakerVoiceConfig?.speakerVoiceConfigs ?? [];
    expect(speakers.map((speaker) => speaker.speaker)).toEqual(["Lukas", "Anna"]);
    expect(onlyPart(scene).map((part) => [part.speechMetadata.speaker, part.text])).toEqual([
      ["Lukas", "Einen Kaffee, bitte."],
      ["Anna", "Gerne."],
    ]);
    expect(style(scene, 1)).toContain("lightly playful");
    expect(speakers.map((speaker) => speaker.voiceConfig?.prebuiltVoiceConfig?.voiceName)).toEqual(["Puck", "Sulafat"]);
    expect(speakers.map((speaker) => speaker.voiceConfig?.prebuiltVoiceConfig?.voiceName)).not.toContain("Achernar");
  });

  it("records the segment kind and the Gemini error when speech falls back", () => {
    expect(geminiFallbackFields({
      segmentId: "intro",
      kind: "narration",
      speaker: "teacher",
      language: "en-US",
      delivery: "warm",
      error: new Error("TTS_EMPTY_AUDIO"),
    })).toEqual({
      segmentId: "intro",
      segmentKind: "narration",
      speaker: "teacher",
      language: "en-US",
      delivery: "warm",
      errorMessage: "TTS_EMPTY_AUDIO",
      errorCode: "unknown",
      httpStatus: "unknown",
    });
    const apiError = Object.assign(new Error("Request contains an invalid argument."), { status: 400, code: "INVALID_ARGUMENT" });
    expect(geminiFallbackFields({
      segmentId: "seg_01",
      kind: "narration",
      speaker: "teacher",
      language: "en-US",
      delivery: "warm",
      error: apiError,
    })).toMatchObject({
      errorMessage: "Request contains an invalid argument.",
      errorCode: "INVALID_ARGUMENT",
      httpStatus: "400",
    });
  });

  it("changes the cache key when the line, voice, or style changes", () => {
    const base = geminiSpeechRequest({
      speaker: "speakerA",
      language: "fr-FR",
      text: "Bonjour",
      delivery: "warm",
      level: "B1",
    });
    const otherLine = geminiSpeechRequest({ ...base, speaker: "speakerA", language: "fr-FR", text: "Bonsoir", delivery: "warm", level: "B1" });
    const otherStyle = geminiSpeechRequest({ ...base, speaker: "speakerA", language: "fr-FR", text: "Bonjour", delivery: "playful", level: "B1" });
    const otherVoice = geminiSpeechRequest({ ...base, speaker: "teacher", language: "fr-FR", text: "Bonjour", delivery: "warm", level: "B1" });
    expect(base.cachePath).toMatch(/^tts-cache\/[a-f0-9]{64}\.wav$/);
    expect(new Set([base.cachePath, otherLine.cachePath, otherStyle.cachePath, otherVoice.cachePath]).size).toBe(4);
    expect(cloudCachePath({ voiceName: "ar-XA-Wavenet-A", languageCode: "ar-XA", speakingRate: 0.78, text: "مرحبا" }))
      .toMatch(/^tts-cache\/[a-f0-9]{64}\.mp3$/);
  });
});

describe("cached synthesis", () => {
  const request = geminiSpeechRequest({
    speaker: "teacher",
    language: "en-US",
    text: "Hello",
    delivery: "warm",
    level: "A2",
  });

  it("reuses a cached clip without calling either speech API", async () => {
    const gemini = vi.fn();
    const cloud = vi.fn();
    const rendered = await renderLessonAudio({
      request,
      load: async () => ({ durationMs: 1200 }),
      store: async () => undefined,
      synthesizeGemini: gemini,
      cloud,
    });
    expect(rendered).toEqual({ cachePath: request.cachePath, durationMs: 1200, extension: "wav", engine: "gemini" });
    expect(gemini).not.toHaveBeenCalled();
    expect(cloud).not.toHaveBeenCalled();
  });

  it("stores Gemini PCM as WAV and falls back to Cloud TTS when Gemini fails", async () => {
    const stored: string[] = [];
    const pcm = Buffer.alloc(480);
    const saved = await renderLessonAudio({
      request,
      load: async () => null,
      store: async (path) => { stored.push(path); },
      synthesizeGemini: async () => ({ data: pcm.toString("base64"), mimeType: "audio/pcm" }),
      cloud: async () => ({ cachePath: "tts-cache/cloud.mp3", durationMs: 900 }),
    });
    expect(stored).toEqual([request.cachePath]);
    expect(saved.extension).toBe("wav");
    expect(saved.durationMs).toBe(10);
    // The new clip comes back with its bytes, so a pause can be added without downloading it again.
    expect(saved.bytes?.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(pcmDurationMs(pcm.length)).toBe(10);

    const fallback = await renderLessonAudio({
      request,
      load: async () => null,
      store: async () => undefined,
      synthesizeGemini: async () => { throw new Error("TTS_EMPTY_AUDIO"); },
      cloud: async () => ({ cachePath: "tts-cache/cloud.mp3", durationMs: 900 }),
    });
    expect(fallback.engine).toBe("cloud-tts");
    expect(fallback.extension).toBe("mp3");
    expect(fallback.cachePath).toBe("tts-cache/cloud.mp3");
  });

  it("does not keep Gemini audio far longer than its text, since it has speech the script does not", async () => {
    const stored: string[] = [];
    const errors: unknown[] = [];
    // Ten seconds of audio for one word: the model added words or read its instruction aloud.
    const pcm = Buffer.alloc(24_000 * 2 * 10);
    const rendered = await renderLessonAudio({
      request,
      maxDurationMs: maxSpokenMs("heute", "de-DE"),
      load: async () => null,
      store: async (path) => { stored.push(path); },
      synthesizeGemini: async () => ({ data: pcm.toString("base64"), mimeType: "audio/pcm" }),
      cloud: async () => ({ cachePath: "tts-cache/cloud.mp3", durationMs: 900 }),
      onGeminiError: (error) => errors.push(error),
    });
    expect(rendered.engine).toBe("cloud-tts");
    expect(stored).toEqual([]);
    expect((errors[0] as Error).message).toBe("TTS_AUDIO_TOO_LONG");
  });

  it("allows slow, natural speech", () => {
    expect(maxSpokenMs("heute", "de-DE")).toBe(3_400);
    expect(maxSpokenMs("[[lang:de-DE]]Kann ich deine Bohrmaschine ausleihen?[[/lang]]", "de-DE")).toBe(7_000);
    expect(maxSpokenMs("駅はどこですか。", "ja-JP")).toBeGreaterThan(5_000);
  });
});

describe("PCM wrapping", () => {
  it("wraps 24 kHz 16-bit mono PCM as a WAV expo-audio can play", () => {
    const pcm = Buffer.alloc(48_000);
    const wav = wrapPcm16AsWav(pcm);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.subarray(8, 12).toString("ascii")).toBe("WAVE");
    expect(wav.readUInt32LE(24)).toBe(24_000);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.length).toBe(pcm.length + 44);
    expect(pcmPayload(wav).equals(pcm)).toBe(true);
    const list = Buffer.alloc(8 + 26);
    list.write("LIST", 0);
    list.writeUInt32LE(26, 4);
    const extended = Buffer.concat([wav.subarray(0, 36), list, wav.subarray(36)]);
    expect(pcmPayload(extended).equals(pcm)).toBe(true);
    expect(toPlayableAudio({ data: extended.toString("base64"), mimeType: "audio/wav" }).durationMs).toBe(1_000);
    const joined = concatPcm16([Buffer.alloc(4), Buffer.alloc(4)], 0);
    expect(joined.length).toBe(8);
    const playable = toPlayableAudio({ data: pcm.toString("base64"), mimeType: "audio/pcm" });
    expect(playable.contentType).toBe("audio/wav");
    expect(playable.durationMs).toBe(1_000);
    expect(pcmDurationMs(pcm.length)).toBe(1_000);
    const paused = pcmWithTrailingSilence(Buffer.alloc(480), 1_000);
    expect(paused.length - 480).toBe(24_000 * 2);
    expect(pcmDurationMs(paused.length) - pcmDurationMs(480)).toBe(1_000);
  });

  it("leaves an existing WAV payload untouched", () => {
    const wav = wrapPcm16AsWav(Buffer.alloc(4));
    const playable = toPlayableAudio({ data: wav.toString("base64"), mimeType: "audio/wav" });
    expect(playable.bytes.equals(wav)).toBe(true);
  });
});

describe("Flash or Flash-Lite per line", () => {
  const lesson = { purpose: "lesson" as const, targetLanguage: "de-DE" as const };

  it("uses Lite for the tutor in the learner's own language and Flash for what they copy", () => {
    expect(ttsTierFor({ ...lesson, speaker: "teacher", language: "en-US" })).toBe("lite");
    expect(ttsTierFor({ ...lesson, speaker: "teacher", language: "de-DE" })).toBe("flash");
    expect(ttsTierFor({ ...lesson, speaker: "speakerA", language: "en-US" })).toBe("flash");
    expect(ttsTierFor({ ...lesson, speaker: "speakerB", language: "de-DE" })).toBe("flash");
  });

  it("uses Lite for answer feedback and Flash for phrase previews", () => {
    expect(ttsTierFor({ purpose: "feedback", speaker: "teacher", language: "hi-IN", targetLanguage: "hi-IN" })).toBe("lite");
    expect(ttsTierFor({ purpose: "preview", speaker: "teacher", language: "en-US", targetLanguage: "de-DE" })).toBe("flash");
  });

  it("keeps languages Lite does not list on Flash", () => {
    expect(ttsTierFor({ ...lesson, speaker: "teacher", language: "sv-SE" })).toBe("flash");
    expect(ttsTierFor({ ...lesson, speaker: "teacher", language: "zh-TW" })).toBe("flash");
    expect(ttsTierFor({ purpose: "feedback", speaker: "teacher", language: "sv-SE", targetLanguage: "sv-SE" })).toBe("flash");
  });

  it("keeps a mixed tutor line on one model so the voice does not change mid-sentence", () => {
    expect(lineTtsTier({ ...lesson, speaker: "teacher", languages: ["en-US"] })).toBe("lite");
    expect(lineTtsTier({ ...lesson, speaker: "teacher", languages: ["en-US", "de-DE", "en-US"] })).toBe("flash");
    expect(lineTtsTier({ ...lesson, speaker: "teacher", languages: ["en-US", "sv-SE"] })).toBe("flash");
    expect(lineTtsTier({ ...lesson, speaker: "teacher", languages: [] })).toBe("flash");
  });

  it("tries Lite first, then Flash, and can switch Lite off", () => {
    const flash = "gemini-3.8-flash-tts";
    const lite = "gemini-3.8-flash-lite-tts";
    expect(ttsModelChain("lite", flash, lite)).toEqual([lite, flash]);
    expect(ttsModelChain("flash", flash, lite)).toEqual([flash]);
    expect(ttsModelChain("lite", flash, "off")).toEqual([flash]);
    expect(ttsModelChain("lite", flash, flash)).toEqual([flash]);
  });
});
