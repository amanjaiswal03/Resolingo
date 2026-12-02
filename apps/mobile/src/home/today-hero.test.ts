import { describe, expect, it } from "vitest";
import type { DailyPick, Lesson } from "@resolingo/shared";
import { withTodayCardBackgrounds } from "./today-card-background";
import { dailyCardId, deckNeighborIndex, deckSwipeDirection, newLessonsLeftLabel, preparingLine, todayDeck, todayPlaybackLabel } from "./today-hero";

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

const base = { pick: null, pickLoading: false, lessons: [] as Lesson[], today: TODAY, capReached: false };
const daily = dailyCardId(TODAY);
const next = { id: `next:${TODAY}`, hero: { kind: "next" } };

describe("today's card stack", () => {
  it("offers today's planned lesson first", () => {
    expect(todayDeck({ ...base, pick: pick() })).toMatchObject([
      { id: daily, hero: { kind: "pick", retry: false } },
      { ...next, hero: { kind: "next", type: "grammar" } },
    ]);
  });

  it.each([
    ["grammar", "conversation"],
    ["conversation", "grammar"],
  ] as const)("suggests %s's opposite when today's pick is the only lesson", (dailyType, expectedType) => {
    const yesterday = lesson({ quotaDate: "2026-11-23", createdAt: "2026-11-23T09:00:00.000Z", type: expectedType });
    expect(todayDeck({ ...base, pick: pick({ type: dailyType }), lessons: [yesterday] })).toMatchObject([
      { id: daily, hero: { kind: "pick" } },
      { ...next, hero: { kind: "next", type: expectedType } },
    ]);
  });

  it("keeps the pick in one slot from generation through completion", () => {
    const planned = { ...base, pick: pick({ lessonId: "l1" }) };
    expect(todayDeck(planned)).toMatchObject([
      { id: daily, hero: { kind: "preparing", title: "Order a coffee to take away", status: null, progress: 5 } },
      next,
    ]);
    expect(todayDeck({ ...planned, lessons: [lesson({ status: "synthesizing_audio", progress: 70 })] }))
      .toMatchObject([{ id: daily, hero: { kind: "preparing", status: "synthesizing_audio", progress: 70, title: "Kaffee to go" } }, next]);
    expect(todayDeck({ ...planned, lessons: [lesson({})] }))
      .toMatchObject([{ id: daily, hero: { kind: "ready", fromPick: true } }, next]);
    expect(todayDeck({ ...planned, lessons: [lesson({ completed: true })], capReached: true }))
      .toMatchObject([{ id: daily, hero: { kind: "done", fromPick: true } }, next]);
  });

  it("recognizes the daily lesson even when its document arrives before the pick", () => {
    expect(todayDeck({ ...base, pickLoading: true, lessons: [lesson({ plan: { kind: "daily", date: TODAY } })] }))
      .toMatchObject([{ id: daily, hero: { kind: "ready", fromPick: true } }, next]);
  });

  it("keeps custom lessons on their cards as they prepare, become ready, and finish", () => {
    const pending = { lessonId: "new", type: "grammar" as const, date: TODAY, fromPick: false };
    const plan = { ...base, pick: pick() };
    const dailyCard = { id: daily, hero: { kind: "pick" } };
    const nextConversation = { ...next, hero: { kind: "next", type: "conversation" } };
    expect(todayDeck({ ...plan, pending })).toMatchObject([
      dailyCard,
      { id: "new", hero: { kind: "preparing", title: "A fresh grammar lesson", status: null } },
      nextConversation,
    ]);
    expect(todayDeck({ ...plan, pending, lessons: [lesson({ id: "new", type: "grammar", status: "synthesizing_audio", progress: 80 })] }))
      .toMatchObject([dailyCard, { id: "new", hero: { kind: "preparing", progress: 80 } }, nextConversation]);
    expect(todayDeck({ ...plan, lessons: [lesson({ id: "new", type: "grammar" })] }))
      .toMatchObject([dailyCard, { id: "new", hero: { kind: "ready", fromPick: false } }, nextConversation]);
    expect(todayDeck({ ...plan, lessons: [lesson({ id: "new", type: "grammar", completed: true })] }))
      .toMatchObject([dailyCard, { id: "new", hero: { kind: "done", fromPick: false } }, nextConversation]);
  });

  it("adds each generated lesson immediately before the final card", () => {
    const lessons = [
      lesson({ id: "earlier" }),
      lesson({ id: "yesterday", quotaDate: "2026-11-23" }),
      lesson({ id: "latest", createdAt: `${TODAY}T09:00:00.000Z` }),
    ];
    expect(todayDeck({ ...base, pick: pick(), lessons }).map((card) => card.id)).toEqual([daily, "earlier", "latest", next.id]);
    expect(todayDeck({ ...base, pickLoading: true, lessons }).map((card) => card.id)).toEqual([daily, "earlier", "latest", next.id]);
    const pending = { lessonId: "pending", type: "grammar" as const, date: TODAY, fromPick: false };
    expect(todayDeck({ ...base, pick: pick(), lessons, pending }).map((card) => card.id))
      .toEqual([daily, "earlier", "latest", "pending", next.id]);
  });

  it("keeps the existing lessons playable at the daily limit", () => {
    const capped = { ...base, capReached: true, lessons: [lesson({ completed: true })] };
    expect(todayDeck({ ...capped, pick: pick() })).toMatchObject([
      { id: daily, hero: { kind: "pick", blocked: true } },
      { id: "l1", hero: { kind: "done" } },
      { ...next, hero: { kind: "next", blocked: true } },
    ]);
    expect(todayDeck({ ...capped, pick: pick({ kind: "welcome" }) })[0]?.hero)
      .toMatchObject({ kind: "pick", blocked: false });
  });

  it("keeps the failed pick in its slot and lets the learner dismiss a failed custom lesson", () => {
    const failed = { ...base, pick: pick({ lessonId: "l1" }), lessons: [lesson({ status: "failed" }), lesson({ id: "new", status: "failed" })] };
    const dailyCard = { id: daily, hero: { kind: "pick", retry: true } };
    expect(todayDeck(failed)).toMatchObject([dailyCard, { id: "new", hero: { kind: "failed" } }, next]);
    expect(todayDeck({ ...failed, dismissedFailures: new Set(["new"]) })).toMatchObject([dailyCard, next]);
  });

  it("always offers a next lesson while the pick loads or when no pick was available", () => {
    const nextConversation = { ...next, hero: { kind: "next", type: "conversation", blocked: false } };
    expect(todayDeck({ ...base, pickLoading: true })).toEqual([{ id: daily, hero: { kind: "loading" } }, nextConversation]);
    expect(todayDeck(base)).toEqual([nextConversation]);
  });

  it("alternates from the latest lesson in the target language, ignoring failed and phrase lessons", () => {
    const lessons = [
      lesson({ id: "failed", type: "grammar", status: "failed", createdAt: `${TODAY}T11:00:00.000Z` }),
      lesson({ id: "phrase", type: "phrase", createdAt: `${TODAY}T10:00:00.000Z` }),
      lesson({ id: "french", type: "grammar", targetLanguage: "fr-FR", createdAt: `${TODAY}T09:00:00.000Z` }),
      lesson({ id: "german", targetLanguage: "de-DE", quotaDate: "2026-11-23", createdAt: "2026-11-23T09:00:00.000Z" }),
    ];
    const nextLesson = todayDeck({ ...base, lessons, targetLanguage: "de-DE" }).slice(-1);
    expect(nextLesson).toEqual([{ ...next, hero: { kind: "next", type: "grammar", blocked: false } }]);
    expect(todayDeck({ ...base, lessons, targetLanguage: "fr-FR" }).slice(-1))
      .toEqual([{ ...next, hero: { kind: "next", type: "conversation", blocked: false } }]);
  });

  it("keeps the replay shortcut when the daily limit was reached and there are no cards for today", () => {
    const previous = lesson({ quotaDate: "2026-11-23" });
    expect(todayDeck({ ...base, capReached: true, lessons: [previous] })).toMatchObject([
      { id: daily, hero: { kind: "capped", lastLesson: previous } },
      { ...next, hero: { kind: "next", blocked: true } },
    ]);
  });

  it("uses the last generation time when a retried lesson finishes on an older card", () => {
    const retried = lesson({
      id: "retried",
      type: "grammar",
      manifest: { completedAt: `${TODAY}T10:00:00.000Z`, segmentCount: 1, totalDurationMs: 300_000 },
    });
    const conversation = lesson({ createdAt: `${TODAY}T09:00:00.000Z` });
    expect(todayDeck({ ...base, lessons: [conversation, retried] }).slice(-1))
      .toEqual([{ ...next, hero: { kind: "next", type: "conversation", blocked: false } }]);
  });
});

describe("Today card backgrounds", () => {
  it("uses distinct backgrounds for cards with the same lesson type and status, including colliding IDs", () => {
    const cards = todayDeck({ ...base, pick: pick(), lessons: [lesson({ id: "a" }), lesson({ id: "i" })] });
    const styled = withTodayCardBackgrounds(cards);
    expect(new Set(styled.map((card) => card.background.colors)).size).toBe(4);
  });

  it("keeps backgrounds when a lesson changes status or a new lesson is added", () => {
    const previous = lesson({ id: "a", status: "synthesizing_audio" });
    const planned = { ...base, pick: pick() };
    const existing = withTodayCardBackgrounds(todayDeck({ ...planned, lessons: [previous] }));
    const lessons = [
      { ...previous, status: "ready" as const },
      lesson({ id: "i", createdAt: `${TODAY}T09:00:00.000Z` }),
    ];
    const updated = withTodayCardBackgrounds(todayDeck({ ...planned, lessons }));
    expect(updated.filter((card) => card.id === daily || card.id === "a").map((card) => card.background))
      .toEqual(existing.filter((card) => card.id !== next.id).map((card) => card.background));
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
