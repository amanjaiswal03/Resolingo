import {
  LanguageIdSchema,
  lessonDisplayText,
  learningReviewKey,
  normalizeLearningReview,
  phrasesToRemember,
  reviewAsPhrase,
  reviewItemId,
  selectDueReviews,
  selectWarmupReviews,
  touchReview,
  type LanguageId,
  type CurriculumReviewSignal,
  type LessonSegment,
  type PimsleurPhrase,
  type ReviewItem,
  type SpeakerNames,
} from "@resolingo/shared";
import type { DocumentData } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { db } from "./firebase.js";
import { learnerContextPath } from "./context.js";

const MAX_STORED_ITEMS = 80;
const WARMUP_COOLDOWN_MS = 12 * 60 * 60 * 1_000;
const MAX_RECENT_KEYS = 32;

type WarmupUse = { key: string; at: number };

function recentWarmups(data: DocumentData | undefined, nativeLanguage: LanguageId, now: number): WarmupUse[] {
  const entries: unknown = data?.warmupByNative?.[nativeLanguage];
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry): entry is WarmupUse => entry && typeof entry.key === "string" && typeof entry.at === "number"
    && entry.at <= now && now - entry.at < WARMUP_COOLDOWN_MS);
}

export function updateWarmupHistory(data: DocumentData | undefined, nativeLanguage: LanguageId, keys: readonly string[], now: number) {
  const selected = new Set(keys);
  return {
    warmupByNative: { [nativeLanguage]: [
      ...[...selected].map((key) => ({ key, at: now })),
      ...recentWarmups(data, nativeLanguage, now).filter(({ key }) => !selected.has(key)),
    ].slice(0, MAX_RECENT_KEYS) },
  };
}

function asItem(id: string, value: DocumentData): ReviewItem | null {
  const text = typeof value.text === "string" ? value.text.trim() : "";
  const translation = typeof value.translation === "string" ? value.translation.trim() : "";
  const language = LanguageIdSchema.safeParse(value.language);
  const nativeLanguage = LanguageIdSchema.safeParse(value.nativeLanguage);
  const dueAt = typeof value.dueAt === "string" ? value.dueAt : "";
  if (!text || !translation || !language.success || !nativeLanguage.success || Number.isNaN(Date.parse(dueAt))) return null;
  const speaker = value.speaker === "speakerB" ? "speakerB" : "speakerA";
  const ruleId = typeof value.ruleId === "string" ? value.ruleId.trim() : "";
  return {
    id,
    text,
    translation,
    language: language.data,
    nativeLanguage: nativeLanguage.data,
    speaker,
    ...(ruleId ? { ruleId } : {}),
    strength: Number.isFinite(value.strength) ? Number(value.strength) : 1,
    intervalDays: Number.isFinite(value.intervalDays) ? Number(value.intervalDays) : 1,
    lastSeen: typeof value.lastSeen === "string" ? value.lastSeen : dueAt,
    dueAt,
  };
}

/** Due phrases from earlier lessons. No history, or a read error, just means a normal lesson. */
export async function loadDueReviewPhrases(
  uid: string,
  language: LanguageId,
  nativeLanguage: LanguageId,
  options: { now: number; seed: string; preferredRule?: string | undefined },
): Promise<PimsleurPhrase[]> {
  const { now, seed, preferredRule } = options;
  try {
    const [snapshot, memory] = await Promise.all([
      db.collection(`users/${uid}/reviewItems`).where("language", "==", language).where("nativeLanguage", "==", nativeLanguage)
        .limit(MAX_STORED_ITEMS).get(),
      db.doc(learnerContextPath(uid, language)).get(),
    ]);
    const items = snapshot.docs.flatMap((doc) => {
      const item = asItem(doc.id, doc.data());
      return item ? [item] : [];
    });
    if (!items.length) return [];
    const reviews = db.collection(`users/${uid}/skillReviews/${nativeLanguage}_${language}/items`);
    const keys = new Map(items.map((item) => {
      const target = normalizeLearningReview(lessonDisplayText(reviewAsPhrase(item).text), language);
      const meaning = normalizeLearningReview(lessonDisplayText(item.translation), nativeLanguage);
      return [item.id, [learningReviewKey([target]), learningReviewKey([target, meaning])]];
    }));
    let ratings = new Map<string, DocumentData | undefined>();
    try {
      const refs = [...new Set([...keys.values()].flat())].map((id) => reviews.doc(id));
      ratings = new Map((await db.getAll(...refs)).map((doc) => [doc.id, doc.data()]));
    } catch {
      logger.warn("audio_recall_progress_unavailable", { uid });
    }
    const lastRatings = new Map<string, CurriculumReviewSignal["lastRating"]>();
    const scheduled = items.map((item) => {
      const rating = (keys.get(item.id) ?? []).flatMap((key) => {
        const progress = ratings.get(key);
        return progress && Number.isFinite(progress.reviewedAt) && Number.isFinite(progress.dueAt) ? [progress] : [];
      }).sort((a, b) => b.reviewedAt - a.reviewedAt)[0];
      if (rating?.lastRating === "forgot" || rating?.lastRating === "almost" || rating?.lastRating === "got-it") {
        lastRatings.set(item.id, rating.lastRating);
      }
      const dueAt = rating?.dueAt;
      return typeof dueAt === "number" && Number.isFinite(dueAt) && Math.abs(dueAt) <= 8.64e15
        ? { ...item, dueAt: new Date(dueAt).toISOString() }
        : item;
    });
    const eligible = selectDueReviews(scheduled, now, language, nativeLanguage, MAX_STORED_ITEMS);
    return selectWarmupReviews(eligible, {
      seed, now, recentlyUsed: new Set(recentWarmups(memory.data(), nativeLanguage, now).map(({ key }) => key)),
      ratings: lastRatings, ...(preferredRule ? { preferredRule } : {}),
    }).map(reviewAsPhrase);
  } catch (error) {
    logger.warn("review_items_unavailable", { uid, error: error instanceof Error ? error.message : "unknown" });
    return [];
  }
}

/**
 * Remember the phrases a finished lesson actually drilled.
 * Writes stay on the admin SDK. Clients cannot read or write this collection.
 */
export async function recordLessonReviews(uid: string, lessonId: string): Promise<void> {
  const lessonRef = db.doc(`users/${uid}/lessons/${lessonId}`);
  const userRef = db.doc(`users/${uid}`);
  const [lessonSnap, userSnap] = await Promise.all([lessonRef.get(), userRef.get()]);
  const lesson = lessonSnap.data();
  const user = userSnap.data();
  if (!lesson || lesson.reviewsRecorded === true || lesson.completed !== true) return;
  const target = LanguageIdSchema.safeParse(lesson.targetLanguage ?? user?.targetLanguage);
  const native = LanguageIdSchema.safeParse(lesson.nativeLanguage ?? user?.nativeLanguage);
  if (!target.success || !native.success) return;
  const names = lesson.speakerNames as SpeakerNames | undefined;
  if (!names?.teacher || !names.speakerA || !names.speakerB) return;
  const segments = Array.isArray(lesson.segments) ? lesson.segments as LessonSegment[] : [];
  const seen = phrasesToRemember(segments, names, target.data, native.data);
  if (seen.length === 0) {
    await lessonRef.set({ reviewsRecorded: true }, { merge: true });
    return;
  }
  const now = Date.now();
  const ruleId = (lesson.type === "grammar" || lesson.type === "phrase") && typeof lesson.ruleId === "string" ? lesson.ruleId.trim() : "";
  const collection = db.collection(`users/${uid}/reviewItems`);
  const refs = seen.map((phrase) => collection.doc(reviewItemId(target.data, phrase.text)));
  const existing = await db.getAll(...refs);
  const batch = db.batch();
  seen.forEach((phrase, index) => {
    const current = existing[index]?.data();
    const item = touchReview(current ? asItem(refs[index]!.id, current) ?? undefined : undefined, {
      text: phrase.text,
      translation: phrase.translation,
      language: target.data,
      nativeLanguage: native.data,
      speaker: phrase.speaker,
      ...(ruleId ? { ruleId } : {}),
    }, now);
    batch.set(refs[index]!, item);
  });
  batch.set(lessonRef, { reviewsRecorded: true }, { merge: true });
  await batch.commit();
  const stored = await collection.limit(MAX_STORED_ITEMS + seen.length).get();
  if (stored.size <= MAX_STORED_ITEMS) return;
  const freshIds = new Set(refs.map((ref) => ref.id));
  const extras = stored.docs
    .filter((doc) => !freshIds.has(doc.id))
    .map((doc) => ({ doc, due: Date.parse(typeof doc.data().dueAt === "string" ? doc.data().dueAt : "") }))
    .sort((left, right) => right.due - left.due)
    .slice(0, stored.size - MAX_STORED_ITEMS);
  const trim = db.batch();
  for (const extra of extras) trim.delete(extra.doc.ref);
  await trim.commit();
}
