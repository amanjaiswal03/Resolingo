import { describe, expect, it } from "vitest";
import type { DailyPick, Lesson } from "@resolingo/shared";
import { newLessonsLeftLabel, preparingLine, todayHero } from "./today-hero";

const TODAY = "2026-11-24";

const pick = (extra: Partial<DailyPick> = {}): DailyPick => ({
  kind: "daily",
  date: TODAY,
  type: "conversation",
  level: "A2",
  title: "Order a coffee to take away",
  reason: "use-grammar",
  why: "Puts Present tense of sein to work",
  scenario: "Order a coffee to take away",
  ...extra,
});

const lesson = (extra: Partial<Lesson>): Lesson => ({
  id: "l1",
  type: "conversation",
  status: "ready",
  progress: 100,
  quotaDate: TODAY,
  title: "Kaffee to go",
  topic: "",
  summary: "",
  speakerNames: { teacher: "Mia", speakerA: "Leo", speakerB: "Ana" },
  segments: [],
  completed: false,
  createdAt: "2026-11-24T08:00:00.000Z",
  updatedAt: "2026-11-24T08:00:00.000Z",
  ...extra,
});

const base = { pick: null, pickLoading: false, lessons: [] as Lesson[], today: TODAY, capReached: false, openedLessonIds: new Set<string>() };

describe("today hero", () => {
  it("offers today's planned lesson first", () => {
    expect(todayHero({ ...base, pick: pick() })).toMatchObject({ kind: "pick", retry: false });
  });

  it("shows the lesson being prepared, even before its document arrives", () => {
    expect(todayHero({ ...base, pick: pick({ lessonId: "l1" }) })).toMatchObject({ kind: "preparing", lessonId: "l1", title: "Order a coffee to take away", status: null, progress: 5 });
    expect(todayHero({ ...base, pick: pick({ lessonId: "l1" }), lessons: [lesson({ status: "synthesizing_audio", progress: 70 })] }))
      .toMatchObject({ kind: "preparing", status: "synthesizing_audio", progress: 70, title: "Kaffee to go" });
  });

  it("shows a lesson the learner started themselves while it is prepared", () => {
    expect(todayHero({ ...base, pick: pick(), lessons: [lesson({ id: "own", status: "generating_content", progress: 30 })] }))
      .toMatchObject({ kind: "preparing", lessonId: "own" });
  });

  it("puts a ready lesson ahead of today's plan", () => {
    expect(todayHero({ ...base, pick: pick({ lessonId: "l1" }), lessons: [lesson({})] })).toMatchObject({ kind: "ready", fromPick: true });
    expect(todayHero({ ...base, pick: pick(), lessons: [lesson({ id: "own" })] })).toMatchObject({ kind: "ready", fromPick: false });
    // Once opened, the learner's own lesson moves aside for today's plan.
    expect(todayHero({ ...base, pick: pick(), lessons: [lesson({ id: "own" })], openedLessonIds: new Set(["own"]) })).toMatchObject({ kind: "pick" });
  });

  it("waits for the opened-lessons list before calling a lesson unopened", () => {
    expect(todayHero({ ...base, pick: pick(), lessons: [lesson({ id: "own" })], openedLessonIds: null })).toMatchObject({ kind: "pick" });
  });

  it("celebrates a finished lesson and says when the day's lessons are used", () => {
    const done = { ...base, pick: pick({ lessonId: "l1" }), lessons: [lesson({ completed: true })] };
    expect(todayHero(done)).toMatchObject({ kind: "done", canMakeMore: true });
    expect(todayHero({ ...done, capReached: true })).toMatchObject({ kind: "capped", lastLesson: { id: "l1" } });
    expect(todayHero({ ...base, pick: pick(), capReached: true, lessons: [lesson({ completed: true })] })).toMatchObject({ kind: "capped" });
  });

  it("shows a lesson started on Today as preparing before its document arrives", () => {
    expect(todayHero({ ...base, pick: pick(), pending: { lessonId: "new", type: "grammar" } }))
      .toMatchObject({ kind: "preparing", lessonId: "new", title: "A fresh grammar lesson", status: null });
    expect(todayHero({ ...base, pick: pick(), pending: { lessonId: "new", type: "grammar" }, lessons: [lesson({ id: "new", status: "synthesizing_audio", progress: 80 })] }))
      .toMatchObject({ kind: "preparing", lessonId: "new", progress: 80 });
  });

  it("offers to try again when a lesson started on Today fails", () => {
    expect(todayHero({ ...base, pick: pick(), pending: { lessonId: "new", type: "conversation" }, lessons: [lesson({ id: "new", status: "failed" })] }))
      .toEqual({ kind: "failed", lessonId: "new" });
    // A failed lesson of the day keeps its own Try again on the pick card.
    expect(todayHero({ ...base, pick: pick({ lessonId: "l1" }), pending: { lessonId: "l1", type: "conversation" }, lessons: [lesson({ status: "failed" })] }))
      .toMatchObject({ kind: "pick", retry: true });
  });

  it("falls back to a fresh lesson when no pick loads", () => {
    expect(todayHero({ ...base, pickLoading: true })).toEqual({ kind: "loading" });
    expect(todayHero(base)).toEqual({ kind: "fresh" });
  });
});

describe("today copy", () => {
  it("explains the daily limit as what the learner can still do", () => {
    expect(newLessonsLeftLabel(0, false)).toBe("You can make 3 more new lessons today.");
    expect(newLessonsLeftLabel(2, false)).toBe("You can make 1 more new lesson today.");
    expect(newLessonsLeftLabel(3, false)).toBe("You’ve made today’s new lessons. More tomorrow.");
    expect(newLessonsLeftLabel(3, true)).toBeNull();
  });

  it("names the current preparing step", () => {
    expect(preparingLine(null)).toBe("Choosing a fresh topic");
    expect(preparingLine("synthesizing_audio")).toBe("Recording the voices");
  });
});
