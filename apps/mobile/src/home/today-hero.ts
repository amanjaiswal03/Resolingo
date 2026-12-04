import type { DailyPick, LanguageId, Lesson, LessonStatus, LessonType } from "@resolingo/shared";
import type { LessonPlaybackState } from "@/playback/PlaybackProvider";
import { DAILY_LESSON_CAP } from "./daily-quota";
import { isPreparingLesson } from "./lesson-of-the-day";

export type DailyLessonType = Exclude<LessonType, "phrase">;

export type PendingTodayLesson = {
  lessonId: string;
  type: DailyLessonType;
  date: string;
  fromPick: boolean;
};

export type TodayHero =
  | { kind: "loading" }
  | { kind: "pick"; pick: DailyPick; retry: boolean; blocked: boolean }
  | { kind: "next"; type: DailyLessonType; blocked: boolean }
  | { kind: "review"; hasCompletedLesson: boolean }
  | { kind: "preparing"; type: LessonType; title: string; status: LessonStatus | null; progress: number; fromPick: boolean; welcome: boolean }
  | { kind: "failed"; lesson: Lesson }
  | { kind: "ready"; lesson: Lesson; fromPick: boolean }
  | { kind: "done"; lesson: Lesson; fromPick: boolean }
  | { kind: "capped"; lastLesson: Lesson };

export type TodayCard = { id: string; hero: TodayHero };

export const dailyCardId = (date: string) => `daily:${date}`;

export function pendingCardId(pending: PendingTodayLesson): string {
  return pending.fromPick ? dailyCardId(pending.date) : pending.lessonId;
}

export function todayPlaybackLabel(lessonId: string, activeId: string | null, state: LessonPlaybackState) {
  if (lessonId !== activeId) return "Play lesson";
  switch (state) {
    case "loading": return "Loading lesson…";
    case "playing": return "Playing";
    case "paused": return "Resume lesson";
    case "finished": return "Play lesson";
  }
}

export function deckNeighborIndex(index: number, count: number, direction: -1 | 1): number {
  return count > 1 ? (index + direction + count) % count : -1;
}

export function deckSwipeDirection(translation: number, velocity: number, width: number): -1 | 0 | 1 {
  "worklet";
  const distance = Math.abs(translation);
  const fling = distance >= 20 && Math.abs(velocity) >= 650 && translation * velocity > 0;
  if (distance < Math.min(width * 0.25, 88) && !fling) return 0;
  return translation < 0 ? 1 : translation > 0 ? -1 : 0;
}

const freshTitle = { conversation: "A fresh conversation", grammar: "A fresh grammar lesson" } as const;

function preparing(lesson: Lesson | undefined, type: LessonType, fallback: string, fromPick: boolean, welcome = false): TodayHero {
  return {
    kind: "preparing", type, fromPick, welcome,
    title: lesson?.title && lesson.title !== "Preparing your lesson" ? lesson.title : fallback,
    status: lesson?.status ?? null,
    progress: lesson?.progress ?? 5,
  };
}

function lessonCard(lesson: Lesson, fromPick: boolean): TodayHero {
  if (lesson.status === "failed") return { kind: "failed", lesson };
  if (isPreparingLesson(lesson.status)) {
    const title = lesson.type === "phrase" ? "Phrase practice" : freshTitle[lesson.type];
    return preparing(lesson, lesson.type, title, fromPick, lesson.plan?.kind === "welcome");
  }
  return lesson.completed
    ? { kind: "done", lesson, fromPick }
    : { kind: "ready", lesson, fromPick };
}

/** Keep the daily pick first, followed by today’s lessons and the create and review cards. */
export function todayDeck(input: {
  pick: DailyPick | null;
  pending?: PendingTodayLesson | null;
  pickLoading: boolean;
  lessons: readonly Lesson[];
  today: string;
  targetLanguage?: LanguageId | undefined;
  capReached: boolean;
  dismissedFailures?: ReadonlySet<string>;
  review?: { hasCompletedLesson: boolean };
}): TodayCard[] {
  const { pick, lessons, today, targetLanguage, capReached } = input;
  const pending = input.pending?.date === today ? input.pending : undefined;
  const unconfirmed = pending && !lessons.some((lesson) => lesson.id === pending.lessonId) ? pending : undefined;
  const newestFirst = [...lessons].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const todayLessons = newestFirst.filter((lesson) => lesson.quotaDate === today);
  const linkedId = (pending?.fromPick ? pending.lessonId : undefined) ?? pick?.lessonId;
  const pickedLesson = (linkedId ? lessons.find((lesson) => lesson.id === linkedId) : undefined)
    ?? (!linkedId ? todayLessons.find((lesson) => lesson.plan?.date === today) : undefined);
  const cards: TodayCard[] = [];

  if (pick || pickedLesson || pending?.fromPick) {
    const id = dailyCardId(today);
    if (pickedLesson && (pickedLesson.status !== "failed" || !pick)) {
      const hero = pick && isPreparingLesson(pickedLesson.status)
        ? preparing(pickedLesson, pick.type, pick.title, true, pick.kind === "welcome")
        : lessonCard(pickedLesson, true);
      cards.push({ id, hero });
    } else if (!pickedLesson && (pending?.fromPick || linkedId)) {
      const type = pending?.type ?? pick?.type ?? "conversation";
      cards.push({ id, hero: preparing(undefined, type, pick?.title ?? freshTitle[type], true, pick?.kind === "welcome") });
    } else if (pick) {
      cards.push({ id, hero: { kind: "pick", pick, retry: pickedLesson?.status === "failed", blocked: capReached && pick.kind !== "welcome" } });
    }
  } else if (input.pickLoading) {
    cards.push({ id: dailyCardId(today), hero: { kind: "loading" } });
  }

  for (const lesson of todayLessons.reverse()) {
    if (lesson.id === pickedLesson?.id || lesson.id === linkedId) continue;
    if (lesson.status === "failed" && input.dismissedFailures?.has(lesson.id)) continue;
    cards.push({ id: lesson.id, hero: lessonCard(lesson, false) });
  }
  if (unconfirmed && !unconfirmed.fromPick) {
    cards.push({ id: unconfirmed.lessonId, hero: preparing(undefined, unconfirmed.type, freshTitle[unconfirmed.type], false) });
  }

  if (!cards.length && capReached) {
    const lastLesson = newestFirst.find((lesson) => lesson.status === "ready");
    if (lastLesson) cards.push({ id: dailyCardId(today), hero: { kind: "capped", lastLesson } });
  }

  const dailyType = pick?.type ?? (pickedLesson?.type === "phrase" ? undefined : pickedLesson?.type);
  let latestType = dailyType;
  let latestGeneration = "";
  for (const lesson of newestFirst) {
    if (lesson.type === "phrase" || lesson.status === "failed") continue;
    if (dailyType && lesson.quotaDate !== today) continue;
    if (targetLanguage && lesson.targetLanguage && lesson.targetLanguage !== targetLanguage) continue;
    const generation = isPreparingLesson(lesson.status) ? lesson.updatedAt : lesson.manifest?.completedAt ?? lesson.createdAt;
    if (generation <= latestGeneration) continue;
    latestGeneration = generation;
    latestType = lesson.type;
  }
  const previousType = unconfirmed?.type ?? latestType;
  cards.push({ id: `next:${today}`, hero: { kind: "next", type: previousType === "conversation" ? "grammar" : "conversation", blocked: capReached } });
  if (input.review) cards.push({ id: `review:${today}`, hero: { kind: "review", ...input.review } });
  return cards;
}

/**
 * The daily limit in plain words, shown only next to the choice it affects.
 * Learners read "3 of 3 remaining" as progress, so this says what they can do instead.
 */
export function newLessonsLeftLabel(used: number, unlimited: boolean): string | null {
  if (unlimited) return null;
  const left = Math.max(0, DAILY_LESSON_CAP - used);
  if (left === 0) return "You’ve made today’s new lessons. More tomorrow.";
  return left === 1 ? "You can make 1 more new lesson today." : `You can make ${left} more new lessons today.`;
}

/** One short line under the progress bar, saying what's happening and what comes next. */
export function preparingLine(status: LessonStatus | null): string {
  switch (status) {
    case "generating_content": return "Writing the script for your level";
    case "synthesizing_audio": return "Recording the voices";
    default: return "Choosing a fresh topic";
  }
}
