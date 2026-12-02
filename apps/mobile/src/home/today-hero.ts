import type { DailyPick, Lesson, LessonStatus } from "@resolingo/shared";
import { DAILY_LESSON_CAP } from "./daily-quota";
import { pickCardState } from "./lesson-of-the-day";

const ACTIVE = new Set<LessonStatus>(["queued", "generating_content", "synthesizing_audio"]);

/**
 * The one thing Today asks the learner to do right now. Today shows a single
 * card, and this decides which: a lesson being prepared comes first, then a
 * lesson that is ready to play, then today's planned lesson, and finally a
 * done-for-today card.
 */
export type TodayHero =
  | { kind: "loading" }
  /** Today's planned lesson. Nothing is written until the learner taps Start. */
  | { kind: "pick"; pick: DailyPick; retry: boolean }
  /** No pick could load, so offer a fresh lesson of the usual type. */
  | { kind: "fresh" }
  /** A lesson is being written and voiced right now. */
  | { kind: "preparing"; lessonId: string; title: string; status: LessonStatus | null; progress: number; welcome: boolean }
  /** A lesson the learner started here didn't finish being made. */
  | { kind: "failed"; lessonId: string }
  /** A lesson is ready and not finished yet. */
  | { kind: "ready"; lesson: Lesson; fromPick: boolean }
  /** Today's lesson is finished. `canMakeMore` is false once the daily cap is used. */
  | { kind: "done"; lesson: Lesson; canMakeMore: boolean }
  /** All of today's new lessons are used and nothing is waiting to be played. */
  | { kind: "capped"; lastLesson?: Lesson | undefined };

export function todayHero(input: {
  pick: DailyPick | null;
  /** A lesson just started on Today, shown as preparing before its document arrives. */
  pending?: { lessonId: string; type: "conversation" | "grammar" } | null | undefined;
  pickLoading: boolean;
  lessons: readonly Lesson[];
  today: string;
  capReached: boolean;
  /** Lesson ids the learner has opened at least once, or null while that list loads. */
  openedLessonIds: ReadonlySet<string> | null;
}): TodayHero {
  const { pick, lessons, today, capReached } = input;
  const pickState = pick ? pickCardState({ pick, lessons, capReached }) : undefined;

  const active = lessons.find((lesson) => ACTIVE.has(lesson.status));
  const pending = input.pending;
  const fromPick = Boolean(pending && pick?.lessonId === pending.lessonId);
  if (pending && !fromPick) {
    const lesson = lessons.find((item) => item.id === pending.lessonId);
    if (!lesson && !active) {
      return { kind: "preparing", lessonId: pending.lessonId, title: freshTitle[pending.type], status: null, progress: 5, welcome: false };
    }
    if (lesson?.status === "failed") return { kind: "failed", lessonId: lesson.id };
  }
  if (pick && pickState?.kind === "preparing" && pick.lessonId && (!active || active.id === pick.lessonId)) {
    const lesson = lessons.find((item) => item.id === pick.lessonId);
    return {
      kind: "preparing",
      lessonId: pick.lessonId,
      title: lesson?.title || pick.title,
      status: lesson?.status ?? null,
      progress: pickState.progress,
      welcome: pick.kind === "welcome",
    };
  }
  if (active) {
    return {
      kind: "preparing",
      lessonId: active.id,
      title: active.title,
      status: active.status,
      progress: Number.isFinite(active.progress) ? active.progress : 0,
      welcome: active.plan?.kind === "welcome",
    };
  }

  // Today's pick, once ready, stays the main card until it is finished.
  if (pickState?.kind === "ready") return { kind: "ready", lesson: pickState.lesson, fromPick: true };

  // A lesson made today that the learner hasn't opened yet, newest first.
  const unopened = input.openedLessonIds
    ? lessons
      .filter((lesson) => lesson.status === "ready" && lesson.quotaDate === today && !lesson.completed && !input.openedLessonIds?.has(lesson.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    : undefined;
  if (unopened) return { kind: "ready", lesson: unopened, fromPick: false };

  if (pick && pickState?.kind === "planned") return { kind: "pick", pick, retry: pickState.retry };
  if (pickState?.kind === "done") return capReached ? { kind: "capped", lastLesson: pickState.lesson } : { kind: "done", lesson: pickState.lesson, canMakeMore: true };
  if (capReached) return { kind: "capped", lastLesson: latestReady(lessons) };
  if (!pick && input.pickLoading) return { kind: "loading" };
  return { kind: "fresh" };
}

const freshTitle = { conversation: "A fresh conversation", grammar: "A fresh grammar lesson" } as const;

function latestReady(lessons: readonly Lesson[]): Lesson | undefined {
  return lessons
    .filter((lesson) => lesson.status === "ready")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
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
