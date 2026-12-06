import type { Lesson, LessonStatus, LessonType } from "@resolingo/shared";
import type { LessonPlaybackState } from "@/playback/PlaybackProvider";
import { isPreparingLesson } from "../lesson/lesson-flow";
import { DAILY_LESSON_CAP } from "./daily-quota";

export type DailyLessonType = Exclude<LessonType, "phrase">;

export type PendingTodayLesson = {
  lessonId: string;
  type: DailyLessonType;
  date: string;
};

export type PreparingLesson = { kind: "preparing"; type: LessonType; title: string; status: LessonStatus | null; progress: number };

export type TodayHero =
  | { kind: "create"; type: DailyLessonType; blocked: boolean }
  | { kind: "review"; hasCompletedLesson: boolean }
  | PreparingLesson
  | { kind: "failed"; lesson: Lesson }
  | { kind: "ready"; lesson: Lesson }
  | { kind: "done"; lesson: Lesson };

export type TodayCard = { id: string; hero: TodayHero };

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

function preparing(type: LessonType, lesson?: Lesson): PreparingLesson {
  const fallback = type === "phrase" ? "Phrase practice" : freshTitle[type];
  return {
    kind: "preparing", type,
    title: lesson?.title && lesson.title !== "Preparing your lesson" ? lesson.title : fallback,
    status: lesson?.status ?? null,
    progress: lesson?.progress ?? 5,
  };
}

export function todayPreparation(
  lessons: readonly Lesson[],
  today: string,
  request: PendingTodayLesson | null,
): { id: string; hero: PreparingLesson } | undefined {
  const pending = request?.date === today ? request : null;
  const lesson = pending
    ? lessons.find((item) => item.id === pending.lessonId)
    : lessons.find((item) => item.quotaDate === today && isPreparingLesson(item.status));
  if (lesson) {
    return isPreparingLesson(lesson.status) ? { id: lesson.id, hero: preparing(lesson.type, lesson) } : undefined;
  }
  if (pending) return { id: pending.lessonId, hero: preparing(pending.type) };
  return undefined;
}

function lessonCard(lesson: Lesson): TodayHero {
  if (lesson.status === "failed") return { kind: "failed", lesson };
  if (isPreparingLesson(lesson.status)) return preparing(lesson.type, lesson);
  return { kind: lesson.completed ? "done" : "ready", lesson };
}

/** Show today’s newest lessons first, followed by both creation choices and Review. */
export function todayDeck(input: {
  pending?: PendingTodayLesson | null;
  lessons: readonly Lesson[];
  today: string;
  capReached: boolean;
  dismissedFailures?: ReadonlySet<string>;
  hasCompletedLesson: boolean;
}): TodayCard[] {
  const { lessons, today, capReached, hasCompletedLesson } = input;
  const pending = input.pending?.date === today ? input.pending : undefined;
  const pendingId = pending?.lessonId;
  const todayLessons = lessons.filter((lesson) => lesson.quotaDate === today || lesson.id === pendingId)
    .sort((a, b) => Number(b.id === pendingId) - Number(a.id === pendingId) || b.createdAt.localeCompare(a.createdAt));
  const cards: TodayCard[] = [];

  if (pending && !todayLessons.some((lesson) => lesson.id === pendingId)) {
    cards.push({ id: pending.lessonId, hero: preparing(pending.type) });
  }
  for (const lesson of todayLessons) {
    if (lesson.status === "failed" && input.dismissedFailures?.has(lesson.id)) continue;
    cards.push({ id: lesson.id, hero: lessonCard(lesson) });
  }
  cards.push(
    { id: `create:conversation:${today}`, hero: { kind: "create", type: "conversation", blocked: capReached } },
    { id: `create:grammar:${today}`, hero: { kind: "create", type: "grammar", blocked: capReached } },
    { id: `review:${today}`, hero: { kind: "review", hasCompletedLesson } },
  );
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
