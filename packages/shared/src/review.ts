import type { LanguageId } from "./languages.js";
import type { LessonSegment } from "./schemas.js";
import type { SpeakerNames } from "./speakers.js";
import { isEmptyDrill, type PimsleurPhrase } from "./pimsleur.js";
import { targetAnswerText } from "./answer-text.js";
import { incompleteReviewAnswer, reviewAnswersByMeaning, reviewModelLines } from "./review-content.js";
import { learningReviewKey, normalizeLearningReview, type CurriculumReviewSignal } from "./curriculum-evidence.js";
import { lessonDisplayText } from "./markup.js";

export { findKnownPhrase, phraseSimilarity, KNOWN_SIMILARITY, MAX_WARMUP_REVIEWS, type KnownPhrase } from "./known-phrase.js";

/** A phrase the learner has produced, kept so a later lesson can ask for it again. */
export type ReviewItem = {
  id: string;
  text: string;
  translation: string;
  language: LanguageId;
  nativeLanguage: LanguageId;
  speaker: "speakerA" | "speakerB";
  /** Catalog id of the grammar point, when the phrase was learned in a grammar lesson. */
  ruleId?: string;
  /** How many lessons have asked for this phrase. */
  strength: number;
  /** Days until the next review when no independent recall result exists. */
  intervalDays: number;
  lastSeen: string;
  dueAt: string;
};

const DAY_MS = 86_400_000;
export const MAX_REVIEW_INTERVAL_DAYS = 32;
/** Give shapers backups when candidates overlap today's scene or are too long. */
export const MAX_CARRIED_REVIEWS = 8;

const REMEMBERED_PHASES = new Set(["answer", "review", "recombine", "roleplay", "hook", "example"]);
const REMEMBERED_SPEAKERS = new Set(["speakerA", "speakerB", "teacher"]);

/** Punctuation becomes a space. CJK characters stay together, so an id does not depend on inserted spaces. */
function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/gu, " ").trim();
}

function hashKey(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function reviewItemId(language: string, text: string): string {
  return `item_${hashKey(`${language}:${normalize(text)}`)}`;
}

export function touchReview(
  existing: ReviewItem | undefined,
  seen: { text: string; translation: string; language: LanguageId; nativeLanguage: LanguageId; speaker: "speakerA" | "speakerB"; ruleId?: string },
  seenAt: number,
): ReviewItem {
  // Hearing material in a lesson is exposure. Independent recall controls longer intervals.
  const intervalDays = 1;
  const ruleId = seen.ruleId || existing?.ruleId;
  return {
    id: reviewItemId(seen.language, seen.text),
    text: seen.text,
    translation: seen.translation || existing?.translation || "",
    language: seen.language,
    nativeLanguage: seen.nativeLanguage,
    speaker: seen.speaker,
    ...(ruleId ? { ruleId } : {}),
    strength: (existing?.strength ?? 0) + 1,
    intervalDays,
    lastSeen: new Date(seenAt).toISOString(),
    dueAt: new Date(seenAt + intervalDays * DAY_MS).toISOString(),
  };
}

/** Most overdue first, then the least practiced. Other languages and future items stay out. */
export function selectDueReviews(
  items: readonly ReviewItem[],
  now: number,
  language: LanguageId,
  nativeLanguage: LanguageId,
  limit: number,
): ReviewItem[] {
  const matching = items
    .filter((item) => item.language === language && item.nativeLanguage === nativeLanguage)
    .filter((item) => item.text.trim() && item.translation.trim());
  const models = reviewAnswersByMeaning(matching, language, nativeLanguage);
  return matching
    .filter((item) => Date.parse(item.dueAt) <= now)
    .filter((item) => !incompleteReviewAnswer(item, language, nativeLanguage, models))
    .sort((left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt) || left.strength - right.strength)
    .slice(0, Math.max(0, limit));
}

/** A stored item asked again later. A gloss saved by an older lesson is cut back to the target words. */
export function reviewAsPhrase(item: ReviewItem): PimsleurPhrase {
  return {
    speaker: item.speaker,
    text: targetAnswerText(item.text, { translation: item.translation, language: item.language }),
    translation: item.translation,
    language: item.language,
  };
}

/** Track both the answer and its cue, so near-identical warm-ups can rotate too. */
export function warmupReviewKeys(text: string, translation: string, language: LanguageId, nativeLanguage: LanguageId): string[] {
  return ([["answer", text, language], ["meaning", translation, nativeLanguage]] as const).flatMap(([kind, phrase, locale]) => {
    const key = normalizeLearningReview(lessonDisplayText(phrase), locale);
    return key ? [learningReviewKey([kind, key])] : [];
  });
}

/** Seed the draw per lesson so retries use the same order while due and difficult items get better odds. */
export function selectWarmupReviews(eligible: readonly ReviewItem[], input: {
  seed: string;
  now: number;
  recentlyUsed: ReadonlySet<string>;
  ratings: ReadonlyMap<string, CurriculumReviewSignal["lastRating"]>;
  preferredRule?: string;
}): ReviewItem[] {
  const ranked = eligible.flatMap((item) => {
    const due = Date.parse(item.dueAt);
    if (!Number.isFinite(due) || due > input.now) return [];
    const keys = warmupReviewKeys(reviewAsPhrase(item).text, item.translation, item.language, item.nativeLanguage);
    if (keys.length !== 2 || keys.some((key) => input.recentlyUsed.has(key))) return [];
    const rating = input.ratings.get(item.id);
    const urgency = Math.min(3, Math.log2(1 + (input.now - due) / DAY_MS));
    const weight = 1 + urgency + (rating === "forgot" ? 4 : rating === "almost" ? 2 : 0)
      + (input.preferredRule && item.ruleId === input.preferredRule ? 0.75 : 0);
    const draw = (Number.parseInt(learningReviewKey([input.seed, item.id]).slice(-8), 16) + 1) / 0x100000001;
    return [{ item, keys, rank: -Math.log(draw) / weight }];
  }).sort((a, b) => a.rank - b.rank || a.item.id.localeCompare(b.item.id));
  const used = new Set<string>();
  const selected: ReviewItem[] = [];
  for (const { item, keys } of ranked) {
    if (keys.some((key) => used.has(key))) continue;
    keys.forEach((key) => used.add(key));
    selected.push(item);
    if (selected.length >= MAX_CARRIED_REVIEWS) break;
  }
  return selected;
}

/** Full phrases the learner actually produced. Dialogue playback alone does not count. */
export function phrasesToRemember(
  segments: readonly LessonSegment[],
  names: SpeakerNames,
  language: LanguageId,
  nativeLanguage: LanguageId = "en-US",
): Array<{ text: string; translation: string; speaker: "speakerA" | "speakerB" }> {
  const seen = new Set<string>();
  const phrases: Array<{ text: string; translation: string; speaker: "speakerA" | "speakerB" }> = [];
  const models = reviewAnswersByMeaning(reviewModelLines(segments, language), language, nativeLanguage);
  for (const segment of segments) {
    if (!REMEMBERED_SPEAKERS.has(segment.speaker)) continue;
    if (!segment.phase || !REMEMBERED_PHASES.has(segment.phase)) continue;
    if (segment.language !== language || !segment.translation?.trim()) continue;
    const text = targetAnswerText(segment.text, { translation: segment.translation, language });
    if (isEmptyDrill(text, names)
      || incompleteReviewAnswer({ text, translation: segment.translation }, language, nativeLanguage, models)) continue;
    const key = normalize(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    phrases.push({
      text,
      translation: segment.translation,
      speaker: segment.speaker === "teacher" ? "speakerA" : segment.speaker,
    });
  }
  return phrases;
}
