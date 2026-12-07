import { curriculumCheckId, germanListening } from "@resolingo/shared";
import { describe, expect, it } from "vitest";
import type { CurriculumLesson } from "@/services/lessons";
import { curriculumProgress } from "./curriculum-progress";
import { levelJourney, milestonesByLevel } from "./level-journey";
import { scheduleReview } from "./model";

const pair = { nativeLanguage: "en-US", targetLanguage: "de-DE" } as const;
const DAY = 86_400_000;
const now = 30 * DAY;
const id = (goalId: string, kind: "listen" | "transfer") => curriculumCheckId(goalId, pair.nativeLanguage, pair.targetLanguage, kind);
const passed = (daysAgo: number, context = "review") => ({
  ...scheduleReview(undefined, { attemptId: "a", now: now - daysAgo * DAY, mode: "recall", rating: "got-it" }),
  curriculumEvidence: { firstPassedAt: now - daysAgo * DAY, context },
});

function lesson(goalId: string): CurriculumLesson {
  const listening = germanListening[goalId]?.map((task, index) => ({ ...task, audioPath: `clip-${index}.wav` }));
  return {
    id: goalId, goalId, type: "conversation", completed: true, createdAt: "2026-01-01", updatedAt: "2026-01-01",
    curriculumReview: { prompt: "Respond.", translation: "Answer.", ...(listening ? { listening } : {}) },
  };
}

describe("level journey", () => {
  it("starts with every A1 ability locked and points at a first lesson", () => {
    const journey = levelJourney(curriculumProgress("A1", pair, [], {}, now), "A1");
    expect(journey.unlocked).toBe(0);
    expect(journey.total).toBe(6);
    expect(journey.fraction).toBe(0);
    expect(journey.stages.map((stage) => stage.status)).toEqual(["current", "future", "future", "future", "future"]);
    expect(journey.abilities[0]).toMatchObject({ state: "new", upNext: true, hint: "Starts with a lesson like “Say where you’re from”" });
    expect(journey.goal).toMatchObject({ kind: "build", text: "Unlock all 6 to reach A2: everyday errands." });
  });

  it("moves the bar with each lesson and check, and names the next step", () => {
    const progress = { [id("de-a1-price", "listen")]: passed(2) };
    const journey = levelJourney(curriculumProgress("A1", pair, [lesson("de-a1-price")], progress, now), "A1");
    const requests = journey.abilities.find((ability) => ability.id === "requests")!;
    expect(requests.steps).toEqual([
      { kind: "lesson", done: true }, { kind: "listen", done: true }, { kind: "transfer", done: false },
    ]);
    expect(requests.hint).toBe("Next: say it yourself in a review");
    expect(requests.upNext).toBe(true);
    expect(journey.fraction).toBeGreaterThan(0);
    expect(journey.unlocked).toBe(0);
  });

  it("counts an ability once its checks pass and shows when it was reached", () => {
    const progress = { [id("de-a1-introduce", "transfer")]: passed(3) };
    const journey = levelJourney(curriculumProgress("A1", pair, [], progress, now), "A1");
    expect(journey.unlocked).toBe(1);
    expect(journey.abilities[0]).toMatchObject({ state: "done", reachedAt: now - 3 * DAY, upNext: false });
    expect(journey.abilities[0]!.hint).toMatch(/^You can do this. Reached /);
  });

  it("shows earlier levels as behind you and groups history by level", () => {
    const progress = { [id("de-a1-introduce", "transfer")]: passed(9) };
    const path = curriculumProgress("A2", pair, [], progress, now);
    const journey = levelJourney(path, "A2");
    expect(journey.stages.slice(0, 2).map((stage) => stage.status)).toEqual(["past", "current"]);
    expect(milestonesByLevel(path.milestones)).toEqual([
      expect.objectContaining({ level: "A1", milestones: [expect.objectContaining({ id: "introductions" })] }),
    ]);
  });

  it("keeps the bar short of full until what was learned has stuck", () => {
    const progress = { [id("de-a1-introduce", "transfer")]: passed(3) };
    const journey = levelJourney(curriculumProgress("A2", pair, [], {}, now), "A2");
    expect(journey.fraction).toBe(0);
    expect(levelJourney(curriculumProgress("A1", pair, [], progress, now), "A1").fraction).toBeLessThan(1);
  });
});
