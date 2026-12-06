import { describe, expect, it } from "vitest";
import type { Lesson } from "@resolingo/shared";
import { withTodayCardBackgrounds } from "./today-card-background";
import { deckNeighborIndex, deckSwipeDirection, newLessonsLeftLabel, preparingLine, todayDeck, todayPlaybackLabel, todayPreparation } from "./today-hero";

const TODAY = "2026-11-24";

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

const base = { lessons: [] as Lesson[], today: TODAY, capReached: false, hasCompletedLesson: false };
const conversation = { id: `create:conversation:${TODAY}`, hero: { kind: "create", type: "conversation", blocked: false } };
const grammar = { id: `create:grammar:${TODAY}`, hero: { kind: "create", type: "grammar", blocked: false } };
const review = { id: `review:${TODAY}`, hero: { kind: "review", hasCompletedLesson: false } };

describe("today's card stack", () => {
  it("offers both lesson types, followed by Review", () => {
    expect(todayDeck(base)).toEqual([conversation, grammar, review]);
  });

  it.each(["conversation", "grammar"] as const)("keeps a new %s lesson on its card from preparation to completion", (type) => {
    const pending = { lessonId: "new", type, date: TODAY };
    expect(todayDeck({ ...base, pending })).toMatchObject([
      { id: "new", hero: { kind: "preparing", type, status: null, progress: 5 } },
      conversation, grammar, review,
    ]);
    const queued = lesson({ id: "new", type, status: "synthesizing_audio", progress: 80 });
    expect(todayDeck({ ...base, pending, lessons: [queued] })).toMatchObject([
      { id: "new", hero: { kind: "preparing", progress: 80 } }, conversation, grammar, review,
    ]);
    const ready = lesson({ id: "new", type });
    expect(todayDeck({ ...base, lessons: [ready] })).toMatchObject([
      { id: "new", hero: { kind: "ready", lesson: ready } }, conversation, grammar, review,
    ]);
    expect(todayDeck({ ...base, lessons: [{ ...ready, completed: true }], hasCompletedLesson: true })).toMatchObject([
      { id: "new", hero: { kind: "done" } }, conversation, grammar,
      { ...review, hero: { ...review.hero, hasCompletedLesson: true } },
    ]);
  });

  it("shows today’s lessons newest first and excludes earlier days", () => {
    const lessons = [
      lesson({ id: "earlier", plan: { kind: "daily", date: TODAY } }),
      lesson({ id: "yesterday", quotaDate: "2026-11-23" }),
      lesson({ id: "latest", createdAt: `${TODAY}T09:00:00.000Z` }),
    ];
    expect(todayDeck({ ...base, lessons }).map((card) => card.id))
      .toEqual(["latest", "earlier", conversation.id, grammar.id, review.id]);
    expect(todayDeck({ ...base, pending: { lessonId: "old-request", type: "grammar", date: "2026-11-23" } }))
      .toEqual([conversation, grammar, review]);
  });

  it("keeps the new request first while its server timestamp becomes available", () => {
    const pending = { lessonId: "new", type: "grammar" as const, date: TODAY };
    const earlier = lesson({});
    const preparing = lesson({ id: "new", type: "grammar", status: "queued", createdAt: "1970-01-01T00:00:00.000Z" });
    expect(todayDeck({ ...base, pending, lessons: [earlier] }).slice(0, 2).map((card) => card.id)).toEqual(["new", earlier.id]);
    expect(todayDeck({ ...base, pending, lessons: [earlier, preparing] }).slice(0, 2).map((card) => card.id)).toEqual(["new", earlier.id]);
  });

  it("locks both creation choices at the limit while keeping generated lessons playable", () => {
    expect(todayDeck({ ...base, capReached: true, lessons: [lesson({ completed: true })] })).toMatchObject([
      { id: "l1", hero: { kind: "done" } },
      { ...conversation, hero: { ...conversation.hero, blocked: true } },
      { ...grammar, hero: { ...grammar.hero, blocked: true } },
      review,
    ]);
  });

  it("lets a failed card be dismissed without removing either creation choice", () => {
    const failed = { ...base, lessons: [lesson({ status: "failed" })] };
    expect(todayDeck(failed)).toMatchObject([{ id: "l1", hero: { kind: "failed" } }, conversation, grammar, review]);
    expect(todayDeck({ ...failed, dismissedFailures: new Set(["l1"]) })).toEqual([conversation, grammar, review]);
  });
});

describe("Lessons preparation card", () => {
  it("uses the same card ID and live progress as Today", () => {
    const pending = { lessonId: "new", type: "grammar" as const, date: TODAY };
    const queued = todayPreparation([], TODAY, pending);
    expect(queued).toMatchObject({ id: "new", hero: { kind: "preparing", progress: 5 } });
    expect(todayDeck({ ...base, pending })).toContainEqual(queued);

    const lessons = [lesson({ id: "new", type: "grammar", status: "synthesizing_audio", progress: 76 })];
    const preparing = todayPreparation(lessons, TODAY, pending);
    expect(preparing).toMatchObject({ id: "new", hero: { status: "synthesizing_audio", progress: 76 } });
    expect(todayDeck({ ...base, lessons, pending })).toContainEqual(preparing);
    expect(todayPreparation(lessons, TODAY, null)).toEqual(preparing);
  });

  it("hands off to the regular lesson row when it is ready", () => {
    const pending = { lessonId: "l1", type: "conversation" as const, date: TODAY };
    expect(todayPreparation([lesson({})], TODAY, pending)).toBeUndefined();
    expect(todayPreparation([lesson({ quotaDate: "2026-11-23", status: "queued" })], TODAY, null)).toBeUndefined();
  });
});

describe("Today card backgrounds", () => {
  it("uses distinct backgrounds for the choices and generated lessons", () => {
    const cards = todayDeck({ ...base, lessons: [lesson({ id: "a" }), lesson({ id: "i" })] });
    const styled = withTodayCardBackgrounds(cards);
    expect(new Set(styled.map((card) => card.background.colors)).size).toBe(cards.length);
  });

  it("keeps backgrounds when a lesson changes status or a new lesson joins the front", () => {
    const previous = lesson({ id: "a", status: "synthesizing_audio" });
    const existing = withTodayCardBackgrounds(todayDeck({ ...base, lessons: [previous] }));
    const lessons = [
      { ...previous, status: "ready" as const },
      lesson({ id: "i", createdAt: `${TODAY}T09:00:00.000Z` }),
    ];
    const updated = withTodayCardBackgrounds(todayDeck({ ...base, lessons }));
    expect(updated.filter((card) => card.id !== "i").map((card) => card.background))
      .toEqual(existing.map((card) => card.background));
  });
});

describe("Today playback buttons", () => {
  it("reflects playback state only for the lesson in the player", () => {
    expect(todayPlaybackLabel("a", "a", "loading")).toBe("Loading lesson…");
    expect(todayPlaybackLabel("a", "a", "playing")).toBe("Playing");
    expect(todayPlaybackLabel("a", "a", "paused")).toBe("Resume lesson");
    expect(todayPlaybackLabel("a", "a", "finished")).toBe("Play lesson");
    expect(todayPlaybackLabel("b", "a", "paused")).toBe("Play lesson");
    expect(todayPlaybackLabel("b", "a", "playing")).toBe("Play lesson");
    expect(todayPlaybackLabel("a", null, "loading")).toBe("Play lesson");
  });
});

describe("turning a Today card", () => {
  it("wraps between the first and last cards in both directions", () => {
    expect(deckNeighborIndex(0, 4, -1)).toBe(3);
    expect(deckNeighborIndex(3, 4, 1)).toBe(0);
    expect(deckNeighborIndex(1, 4, -1)).toBe(0);
    expect(deckNeighborIndex(1, 4, 1)).toBe(2);
  });

  it("uses the same neighbor in both directions for two cards", () => {
    expect(deckNeighborIndex(0, 2, -1)).toBe(1);
    expect(deckNeighborIndex(0, 2, 1)).toBe(1);
    expect(deckNeighborIndex(1, 2, -1)).toBe(0);
    expect(deckNeighborIndex(1, 2, 1)).toBe(0);
    expect(deckNeighborIndex(0, 1, -1)).toBe(-1);
    expect(deckNeighborIndex(0, 1, 1)).toBe(-1);
  });

  it("accepts a deliberate drag or a fling and rejects short or reversing drags", () => {
    expect(deckSwipeDirection(-92, -300, 360)).toBe(1);
    expect(deckSwipeDirection(92, 300, 360)).toBe(-1);
    expect(deckSwipeDirection(-24, -800, 360)).toBe(1);
    expect(deckSwipeDirection(-24, 800, 360)).toBe(0);
    expect(deckSwipeDirection(40, 260, 360)).toBe(0);
    expect(deckSwipeDirection(0, 900, 360)).toBe(0);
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
