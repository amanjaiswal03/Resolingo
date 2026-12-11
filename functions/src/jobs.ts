import { createHash } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import {
  CefrLevelSchema,
  CurriculumFocusSchema,
  LanguageIdSchema,
  LessonPlanSchema,
  LessonTypeSchema,
  applyTargetVoices,
  conversationMemory,
  displayLessonSegment,
  visibleLessonText,
  grammarMemory,
  curriculumGoalById,
  type GeneratedLesson,
  type LessonSegment,
  learnerFirstName,
  personalizeSegments,
  stripLearnerPlaceholder,
  warmupReviewKeys,
} from "@resolingo/shared";
import { logger } from "firebase-functions";
import { DAILY_LIMIT, MAX_TASK_ATTEMPTS, REGION, TTS_CONCURRENCY } from "./config.js";
import { mapConcurrent, throttledProgress, ttsConcurrency } from "./concurrency.js";
import { adminFunctions, db } from "./firebase.js";
import { addAcceptedAnswers, withAcceptedAnswers } from "./accepted-answers.js";
import { createVertexLessonClient, geminiModel, generateLessonContent } from "./gemini.js";
import { sendUserPush } from "./push.js";
import { withoutReservation } from "./quota.js";
import { lessonAudioUnits } from "./speech.js";
import { loadDueReviewPhrases, updateWarmupHistory } from "./reviews.js";
import { learnerContextPath, loadLearnerContext } from "./context.js";
import { synthesizeScene, synthesizeSegment } from "./tts.js";
import { createLessonArtwork } from "./artwork.js";

type JobPayload = { uid: string; lessonId: string };

export async function enqueueLesson(payload: JobPayload): Promise<void> {
  await adminFunctions
    .taskQueue<JobPayload>(`locations/${REGION}/functions/generateLessonTask`)
    .enqueue(payload);
}

export async function failLessonAndRelease(
  uid: string,
  lessonId: string,
  quotaDate: string,
  failureCode: string,
  options?: { onlyIfStatus?: string; requireEnqueuePending?: boolean },
): Promise<boolean> {
  const lessonRef = db.doc(`users/${uid}/lessons/${lessonId}`);
  const userRef = db.doc(`users/${uid}`);
  const usageRef = quotaDate ? db.doc(`users/${uid}/dailyUsage/${quotaDate}`) : null;
  return db.runTransaction(async (transaction) => {
    const lesson = await transaction.get(lessonRef);
    const user = await transaction.get(userRef);
    const usage = usageRef ? await transaction.get(usageRef) : null;
    const data = lesson.data();
    const status = typeof data?.status === "string" ? data.status : undefined;
    if (!lesson.exists || status === "ready") return false;
    if (options?.onlyIfStatus && status !== options.onlyIfStatus) return false;
    if (options?.requireEnqueuePending && data?.enqueuePending !== true) return false;
    transaction.update(lessonRef, {
      status: "failed",
      progress: 0,
      failureCode,
      enqueuePending: FieldValue.delete(),
      failedAt: Timestamp.now(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (user.exists && user.data()?.activeLessonId === lessonId) {
      transaction.update(userRef, { activeLessonId: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
    }
    if (usage?.exists) {
      transaction.set(usage.ref, {
        reservations: withoutReservation(usage.data()?.reservations, lessonId),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    return true;
  });
}

export function abandonUnenqueuedLesson(uid: string, lessonId: string, quotaDate: string, failureCode: string): Promise<boolean> {
  return failLessonAndRelease(uid, lessonId, quotaDate, failureCode, { onlyIfStatus: "queued", requireEnqueuePending: true });
}

async function recentTopics(uid: string, key: string): Promise<string[]> {
  const snapshot = await db.doc(`users/${uid}/recentTopics/${key}`).get();
  return (snapshot.data()?.topics ?? []).slice(0, 20) as string[];
}

function validateLessonLanguages(
  lesson: GeneratedLesson,
  nativeLanguage: string,
  targetLanguage: string,
): void {
  for (const segment of lesson.segments) {
    if (segment.language !== nativeLanguage && segment.language !== targetLanguage) {
      throw new Error("MODEL_OUTPUT_LANGUAGE_MISMATCH");
    }
  }
}

// After the audio is done, artwork still being drawn gets this long before the lesson ships without it.
const ARTWORK_GRACE_MS = 2_000;

function settleWithin<T>(promise: Promise<T>, ms: number): Promise<{ done: true; value: T } | { done: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ done: false }>((resolve) => { timer = setTimeout(() => resolve({ done: false }), ms); });
  return Promise.race([promise.then((value) => ({ done: true as const, value })), timeout]).finally(() => clearTimeout(timer));
}

export async function processLessonJob(payload: JobPayload, retryCount: number): Promise<void> {
  const lessonRef = db.doc(`users/${payload.uid}/lessons/${payload.lessonId}`);
  const userRef = db.doc(`users/${payload.uid}`);
  const claimed = await db.runTransaction(async (transaction) => {
    const [lessonSnapshot, userSnapshot] = await Promise.all([transaction.get(lessonRef), transaction.get(userRef)]);
    if (!lessonSnapshot.exists || !userSnapshot.exists) return null;
    const status = lessonSnapshot.data()?.status;
    if (status === "ready" || status === "failed") return null;
    transaction.update(lessonRef, {
      status: "generating_content",
      progress: 15,
      enqueuePending: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      failureCode: FieldValue.delete(),
    });
    return { lesson: lessonSnapshot.data()!, user: userSnapshot.data()! };
  });
  if (!claimed) return;
  const lessonData = claimed.lesson;
  const user = claimed.user;
  const type = LessonTypeSchema.parse(lessonData.type);
  const nativeLanguage = LanguageIdSchema.parse(lessonData.curriculumGoalId ? lessonData.nativeLanguage : user.nativeLanguage);
  const targetLanguage = LanguageIdSchema.parse(lessonData.curriculumGoalId ? lessonData.targetLanguage : user.targetLanguage);
  let level = CefrLevelSchema.parse(lessonData.curriculumGoalId ? lessonData.level : user.level);
  const curriculum = curriculumGoalById(targetLanguage, lessonData.curriculumGoalId, level);
  const curriculumFocus = CurriculumFocusSchema.safeParse(lessonData.curriculumFocus).data;
  const topicKey = `${targetLanguage}-${type}`;
  const planParse = LessonPlanSchema.safeParse(lessonData.plan);
  const plan = planParse.success ? planParse.data : undefined;
  // The welcome lesson is a gift: it never takes one of the day's lessons.
  const welcome = plan?.kind === "welcome";
  const learnerName = learnerFirstName(user);
  const jobStarted = Date.now();

  try {
    let phrase: {
      phraseId: string;
      nativeText: string;
      translation: string;
      transliteration?: string;
      alternatives?: { label: string; text: string }[];
      note?: string;
      inputLanguage?: "native" | "target" | "mixed" | "unknown";
    } | undefined;
    if (type === "phrase") {
      const phraseId = typeof lessonData.phraseId === "string" ? lessonData.phraseId : "";
      const phraseSnap = await db.doc(`users/${payload.uid}/phrases/${phraseId}`).get();
      const stored = phraseSnap.data();
      const nativeText = typeof stored?.nativeText === "string" ? stored.nativeText : "";
      const translation = typeof stored?.translation === "string" ? stored.translation : "";
      if (!phraseId || !nativeText || !translation) throw new Error("PHRASE_NOT_FOUND");
      const storedLevel = CefrLevelSchema.safeParse(stored?.level);
      if (storedLevel.success) level = storedLevel.data;
      const alternatives = Array.isArray(stored?.alternatives)
        ? stored.alternatives.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const record = item as { label?: unknown; text?: unknown };
          if (typeof record.label !== "string" || typeof record.text !== "string") return [];
          return [{ label: record.label, text: record.text }];
        })
        : [];
      const inputLanguage = stored?.inputLanguage === "target" || stored?.inputLanguage === "mixed" || stored?.inputLanguage === "unknown"
        ? stored.inputLanguage
        : "native";
      phrase = {
        phraseId,
        nativeText,
        translation,
        ...(typeof stored?.transliteration === "string" && stored.transliteration ? { transliteration: stored.transliteration } : {}),
        ...(alternatives.length > 0 ? { alternatives } : {}),
        ...(typeof stored?.note === "string" && stored.note ? { note: stored.note } : {}),
        inputLanguage,
      };
    }
    // Conversation and grammar lessons build on each other and on what the learner already knows.
    const builds = type === "conversation" || type === "grammar";
    const [topics, priorReviews, learner] = await Promise.all([
      recentTopics(payload.uid, topicKey),
      builds && !welcome ? loadDueReviewPhrases(payload.uid, targetLanguage, nativeLanguage, {
        now: Date.now(), seed: payload.lessonId, preferredRule: curriculum?.ruleId,
      }) : Promise.resolve([]),
      builds ? loadLearnerContext(payload.uid, targetLanguage, nativeLanguage) : Promise.resolve(undefined),
    ]);
    const content = await generateLessonContent({
      type,
      nativeLanguage,
      targetLanguage,
      level,
      recentTopics: topics,
      ...(priorReviews.length > 0 ? { priorReviews } : {}),
      ...(learner ? { learner } : {}),
      ...(plan && builds ? { plan } : {}),
      ...(curriculum ? { curriculum } : {}),
      ...(curriculumFocus ? { curriculumFocus } : {}),
      ...(phrase ? { phrase } : {}),
      ...(learnerName ? { addressLearner: true } : {}),
    });
    // The name never goes to the model. It fills the {learner} placeholder here, or a short greeting opens the lesson.
    content.segments = personalizeSegments(content.segments, learnerName, nativeLanguage);
    content.title = stripLearnerPlaceholder(content.title);
    content.topic = stripLearnerPlaceholder(content.topic);
    content.summary = stripLearnerPlaceholder(content.summary);
    if (type !== "grammar") {
      const voiced = applyTargetVoices(content.segments, nativeLanguage, targetLanguage);
      if (voiced.leftover.length > 0) {
        logger.warn("native_span_target_language", {
          lessonId: payload.lessonId,
          leftover: voiced.leftover,
        });
      }
      content.segments = voiced.segments;
    }
    validateLessonLanguages(content, nativeLanguage, targetLanguage);
    // Other correct wordings for answers said aloud. Never holds up or fails the lesson:
    // it runs beside the audio, which does not depend on it, and is merged in at the end.
    const acceptedAnswers = addAcceptedAnswers(
      content.segments,
      { nativeLanguage, targetLanguage, level, model: geminiModel() },
      createVertexLessonClient(),
    ).catch(() => content.segments);
    const title = visibleLessonText(content.title);
    const topic = visibleLessonText(content.topic);
    const summary = visibleLessonText(content.summary);
    content.title = title;
    content.topic = topic;
    content.summary = summary;
    // The audio starts while this write is in flight.
    const scriptSaved = lessonRef.update({
      title,
      topic,
      ...(content.conversationSkill ? { conversationSkill: content.conversationSkill } : {}),
      nativeLanguage,
      targetLanguage,
      level,
      ...(content.ruleId ? { ruleId: content.ruleId } : {}),
      ...(curriculum && content.situation ? { curriculumSituation: content.situation } : {}),
      summary,
      speakerNames: content.speakerNames,
      segments: content.segments.map((segment) => displayLessonSegment(segment)),
      status: "synthesizing_audio",
      progress: 40,
      updatedAt: FieldValue.serverTimestamp(),
    });
    // Awaited with the audio below. Until then, a failure must not surface as an unhandled rejection.
    scriptSaved.catch(() => undefined);

    // Artwork is drawn while the audio renders and never holds up or fails the lesson.
    const artwork = createLessonArtwork({ uid: payload.uid, lessonId: payload.lessonId, type, topic });
    // The listening checks are a handful of short clips: they render beside the lesson audio, not after it.
    const listeningAudio = Promise.all((content.curriculumReview?.listening ?? []).map(async (task, index) => {
      try {
        const clip = await synthesizeSegment({
          uid: payload.uid, lessonId: payload.lessonId, level, targetLanguage,
          segment: { id: `listening_${index}`, kind: "example", language: targetLanguage, speaker: "speakerB", delivery: "clear", text: task.text },
        });
        return { ...task, ...(clip.audioPath ? { audioPath: clip.audioPath } : {}) };
      } catch {
        logger.warn("curriculum_listening_audio_unavailable", { lessonId: payload.lessonId, index });
        return task;
      }
    }));
    let completedSegments = 0;
    const progress = throttledProgress((value) => lessonRef.update({
      progress: value,
      updatedAt: FieldValue.serverTimestamp(),
    }), 1_500);
    const units = lessonAudioUnits(content.segments as LessonSegment[]);
    const audioStarted = Date.now();
    const rendered = await mapConcurrent(units, ttsConcurrency(TTS_CONCURRENCY.value()), async (unit) => {
      const synthesized = unit.kind === "teacher"
        ? [await synthesizeSegment({ uid: payload.uid, lessonId: payload.lessonId, level, targetLanguage, segment: unit.segment })]
        : await synthesizeScene({
          uid: payload.uid,
          lessonId: payload.lessonId,
          level,
          targetLanguage,
          segments: unit.segments,
          names: content.speakerNames,
        });
      completedSegments += synthesized.length;
      progress.report(40 + Math.round((completedSegments / content.segments.length) * 55));
      return synthesized;
    });
    const audioMs = Date.now() - audioStarted;
    const [listening, answered] = await Promise.all([listeningAudio, acceptedAnswers, scriptSaved]);
    const segments = withAcceptedAnswers(rendered.flat(), answered);
    content.segments = withAcceptedAnswers(content.segments, answered);
    // Artwork is decoration: if it is still being drawn, the lesson ships now and the picture is added after.
    const artworkNow = await settleWithin(artwork, ARTWORK_GRACE_MS);
    const artworkPath = artworkNow.done ? artworkNow.value : undefined;
    await progress.settle();

    const usageRef = db.doc(`users/${payload.uid}/dailyUsage/${lessonData.quotaDate}`);
    const topicRef = db.doc(`users/${payload.uid}/recentTopics/${topicKey}`);
    const contextRef = db.doc(learnerContextPath(payload.uid, targetLanguage));
    const warmupKeys = content.segments.flatMap((segment) => segment.phase === "warmup" && segment.kind === "drill"
      && segment.language === targetLanguage && segment.translation
      ? warmupReviewKeys(segment.text, segment.translation, targetLanguage, nativeLanguage) : []);
    const memory = type === "grammar"
      ? { grammar: grammarMemory(content, targetLanguage) }
      : type === "conversation" ? { conversation: conversationMemory(content, targetLanguage) } : undefined;
    let published = false;
    await db.runTransaction(async (transaction) => {
      published = false;
      const [currentLesson, usageSnapshot, topicSnapshot, contextSnapshot] = await Promise.all([
        transaction.get(lessonRef),
        transaction.get(usageRef),
        transaction.get(topicRef),
        warmupKeys.length ? transaction.get(contextRef) : Promise.resolve(undefined),
      ]);
      if (!currentLesson.exists || ["failed", "ready"].includes(currentLesson.data()?.status)) return;
      published = true;
      const usage = usageSnapshot.data() ?? {};
      const reservations = withoutReservation(usage.reservations, payload.lessonId);
      const readyCount = welcome
        ? Number(usage.readyCount ?? 0)
        : Math.min(DAILY_LIMIT, Number(usage.readyCount ?? 0) + 1);
      transaction.update(lessonRef, {
        segments: segments.map((segment) => displayLessonSegment(segment)),
        vocabulary: content.vocabulary ?? [],
        ...(content.curriculumReview ? {
          curriculumReview: { ...content.curriculumReview, ...(listening.length ? { listening } : {}) },
        } : {}),
        status: "ready",
        progress: 100,
        ...(artworkPath ? { artworkPath } : {}),
        manifest: {
          totalDurationMs: segments.reduce((total, segment) => total + (segment.durationMs ?? 0), 0),
          segmentCount: segments.length,
          completedAt: new Date().toISOString(),
        },
        updatedAt: FieldValue.serverTimestamp(),
        readyAt: FieldValue.serverTimestamp(),
      });
      transaction.set(usageRef, { readyCount, reservations, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      transaction.update(userRef, { activeLessonId: FieldValue.delete(), lastLessonDate: lessonData.quotaDate, updatedAt: FieldValue.serverTimestamp() });
      const existingTopics = (topicSnapshot.data()?.topics ?? []) as string[];
      const existingFingerprints = (topicSnapshot.data()?.fingerprints ?? []) as string[];
      const previousGoals: unknown = topicSnapshot.data()?.curriculumByNative?.[nativeLanguage];
      const curriculumHistory = Array.isArray(previousGoals)
        ? previousGoals.filter((id): id is string => typeof id === "string" && id !== curriculum?.id)
        : [];
      transaction.set(topicRef, {
        topics: [topic, ...existingTopics.filter((existing) => existing !== topic)].slice(0, 20),
        fingerprints: [
          createHash("sha256").update(topic.trim().toLowerCase()).digest("hex"),
          ...existingFingerprints,
        ].filter((fingerprint, index, values) => values.indexOf(fingerprint) === index).slice(0, 20),
        ...(curriculum ? { curriculumByNative: { [nativeLanguage]: [curriculum.id, ...curriculumHistory].slice(0, 50) } } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      if (memory || warmupKeys.length) transaction.set(contextRef, {
        ...memory,
        ...(warmupKeys.length ? updateWarmupHistory(contextSnapshot?.data(), nativeLanguage, warmupKeys, Date.now()) : {}),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    if (!published) return;
    logger.info("lesson_timing", {
      lessonId: payload.lessonId,
      type,
      units: units.length,
      segments: segments.length,
      audioMs,
      totalMs: Date.now() - jobStarted,
      artworkLate: !artworkNow.done,
    });
    const latePicture = artworkNow.done ? Promise.resolve() : artwork.then(async (path) => {
      if (!path) return;
      await lessonRef.update({ artworkPath: path, updatedAt: FieldValue.serverTimestamp() });
    }).catch((error: unknown) => {
      logger.warn("lesson_artwork_late_failed", {
        lessonId: payload.lessonId,
        errorMessage: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
      });
    });
    await sendUserPush(payload.uid, {
      title: "Your Resolingo lesson is ready",
      body: title,
      data: { path: `/lesson/${payload.lessonId}`, lessonId: payload.lessonId },
      channelId: "lessons",
    });
    logger.info("lesson_ready", { lessonId: payload.lessonId, type });
    await latePicture;
  } catch (error) {
    logger.error("lesson_failed", {
      lessonId: payload.lessonId,
      retryCount,
      failureCode: providerFailureCode(error),
      providerStatus: typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : undefined,
      errorMessage: error instanceof Error ? error.message.slice(0, 500) : undefined,
    });
    if (!isPermanentProviderError(error) && retryCount + 1 < MAX_TASK_ATTEMPTS) {
      await lessonRef.update({ status: "queued", progress: 5, enqueuePending: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
      throw error;
    }
    await failLessonAndRelease(payload.uid, payload.lessonId, typeof lessonData.quotaDate === "string" ? lessonData.quotaDate : "", providerFailureCode(error));
  }
}

function isPermanentProviderError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("PHRASE_NOT_FOUND") || message.includes("MODEL_OUTPUT") || message.includes("TTS_VOICE_UNAVAILABLE") || message.includes("TTS_VOICE_TIER_INVALID")) return true;
  const status = typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: unknown }).status)
    : 0;
  return status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429;
}

function providerFailureCode(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("TTS_VOICE_TIER_INVALID")) return "voice_tier_invalid";
  if (message.includes("TTS_VOICE_UNAVAILABLE")) return "voice_unavailable";
  if (message.includes("PHRASE_NOT_FOUND")) return "phrase_not_found";
  if (message.includes("MODEL_OUTPUT_BLOCKED")) return "lesson_blocked";
  if (message.includes("MODEL_OUTPUT")) return "lesson_validation_failed";
  return "provider_failure";
}
