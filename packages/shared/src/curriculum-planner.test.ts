import { describe, expect, it } from "vitest";
import { recordCurriculumEvidence } from "./curriculum-evidence.js";
import { germanAbilities } from "./german-abilities.js";
import { germanCurriculum } from "./german-curriculum.js";
import { germanListening } from "./german-listening.js";
import {
  isCanonicalSituation, pickSituation, planGermanLesson, situationsFor, type CurriculumLessonEvidence,
} from "./curriculum-planner.js";

const DAY = 86_400_000;
const now = 30 * DAY;
const request = { level: "A1", type: "conversation", seed: "repeatable", now } as const;

describe("adaptive German lessons", () => {
  it("uses the same plan on retries and varies ties across requests", () => {
    const plan = planGermanLesson({ ...request, lessons: [], signals: {} });
    expect(planGermanLesson({ ...request, lessons: [], signals: {} })).toEqual(plan);
    expect(new Set(Array.from({ length: 60 }, (_, index) =>
      planGermanLesson({ ...request, seed: `lesson-${index}`, lessons: [], signals: {} }).goal.id)).size).toBeGreaterThan(1);
  });

  it("uses a recent practised conversation to pick complementary grammar", () => {
    const goalId = "de-a1-travel";
    const lessons: CurriculumLessonEvidence[] = [{ goalId, type: "conversation", completed: true, createdAt: now - DAY }];
    const plan = planGermanLesson({ ...request, type: "grammar", lessons, signals: {} });
    expect(plan.goal.id).toBe(goalId);
    expect(plan.mode).toBe("reinforce");
  });

  it("builds on a conversation once enough of it has been heard, even before it finishes", () => {
    const goalId = "de-a1-travel";
    const partial = { goalId, type: "conversation", completed: false, createdAt: now - DAY, listeningFraction: 0.75 } as const;
    expect(planGermanLesson({ ...request, type: "grammar", lessons: [partial], signals: {} })).toMatchObject({
      goal: { id: goalId }, mode: "reinforce",
    });
  });

  it("revisits missed material when due but does not repeatedly choose today's scene", () => {
    const goalId = "de-a1-price";
    const lessons: CurriculumLessonEvidence[] = [
      { goalId, type: "conversation", completed: true, createdAt: now - 7 * DAY, variant: 1 },
      { goalId: "de-a1-travel", type: "conversation", completed: false, createdAt: now - DAY },
    ];
    const signals = { [goalId]: { transfer: { lastRating: "forgot", reviewedAt: now - DAY, dueAt: now - 1 } } } as const;
    const plan = planGermanLesson({ ...request, lessons, signals });
    expect(plan.goal.id).toBe(goalId);
    expect(situationsFor(goalId).map((item) => item.id)).toContain(plan.situation);
    expect(plan.mode).toBe("reinforce");
  });

  it("starts a goal in its own scene, then rotates through new situations without repeating the last one", () => {
    const goalId = "de-a1-price";
    const pool = situationsFor(goalId).map((item) => item.id);
    expect(pool.length).toBeGreaterThanOrEqual(5);
    expect(pickSituation(goalId, [], "first")).toEqual({ situation: pool[0], earlier: [] });
    const lessons: CurriculumLessonEvidence[] = [];
    for (let index = 0; index < pool.length * 2; index += 1) {
      const { situation, earlier } = pickSituation(goalId, lessons, `lesson-${index}`);
      if (index === 0) expect(situation).toBe(pool[0]);
      else expect(situation).not.toBe(lessons[lessons.length - 1]!.situation);
      expect(earlier).toEqual([...new Set([...lessons].reverse().map((lesson) => lesson.situation))].slice(0, 5));
      lessons.push({ goalId, type: index % 2 ? "grammar" : "conversation", completed: true, createdAt: index * DAY, situation });
    }
    // Two rounds through the pool use every situation twice.
    for (const id of pool) expect(lessons.filter((lesson) => lesson.situation === id)).toHaveLength(2);
    expect(isCanonicalSituation(goalId, pool[0])).toBe(true);
    expect(isCanonicalSituation(goalId, pool[1])).toBe(false);
  });

  it("has a situation pool for every goal of every level", () => {
    for (const goals of Object.values(germanCurriculum)) {
      for (const goal of goals) {
        const pool = situationsFor(goal.id);
        expect(pool.length, goal.id).toBeGreaterThanOrEqual(5);
        expect(new Set(pool.map((item) => item.id)).size, goal.id).toBe(pool.length);
      }
    }
  });

  it("keeps every essential ability backed by its level and authored listening variants", () => {
    for (const [level, abilities] of Object.entries(germanAbilities)) {
      for (const ability of abilities) {
        expect(ability.goals.every((id) => Object.values(germanCurriculum).flat().some((goal) => goal.id === id && goal.level === level))).toBe(true);
        if (!ability.checks.includes("listen")) continue;
        for (const id of ability.goals) {
          const listening = germanListening[id];
          expect(listening, id).toHaveLength(2);
          expect(listening?.[0].text).not.toBe(listening?.[1].text);
        }
      }
    }
  });

  it("requires independent success in a different context after a delay", () => {
    const heard = { independent: true, correct: true, now, context: "train" };
    expect(recordCurriculumEvidence(undefined, { ...heard, independent: false })).toBeUndefined();
    const seen = recordCurriculumEvidence(undefined, heard);
    expect(recordCurriculumEvidence(seen, { ...heard, context: "bus" })).toEqual(seen);
    expect(recordCurriculumEvidence(seen, { ...heard, now: now + DAY })).toEqual(seen);
    const confirmed = recordCurriculumEvidence(seen, { ...heard, now: now + DAY, context: "bus" });
    expect(confirmed?.confirmedAt).toBe(now + DAY);
    expect(recordCurriculumEvidence(confirmed, { ...heard, correct: false, now: now + 2 * DAY })).toEqual(confirmed);
  });
});
