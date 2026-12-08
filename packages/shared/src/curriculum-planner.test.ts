import { describe, expect, it } from "vitest";
import { recordCurriculumEvidence } from "./curriculum-evidence.js";
import { germanAbilities } from "./german-abilities.js";
import { germanCurriculum } from "./german-curriculum.js";
import { germanListening } from "./german-listening.js";
import { planGermanLesson, situationPlan, type CurriculumLessonEvidence } from "./curriculum-planner.js";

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
    expect(plan.stretch).toBe("near");
    expect(plan.mode).toBe("reinforce");
  });

  it("starts a goal in its own scene, then lets the builder invent new situations sized to the learner's strength", () => {
    const goalId = "de-a1-price";
    expect(situationPlan(goalId, [], { mode: "introduce", struggling: false })).toEqual({ earlier: [] });
    const lessons: CurriculumLessonEvidence[] = [
      { goalId, type: "conversation", completed: true, createdAt: 1 },
      { goalId, type: "grammar", completed: true, createdAt: 2, situation: "A market stall, asking a vendor about apples." },
      { goalId, type: "conversation", completed: true, createdAt: 3, situation: "A kiosk, asking a clerk about a newspaper." },
      { goalId: "de-a1-order", type: "conversation", completed: true, createdAt: 4, situation: "A café." },
    ];
    expect(situationPlan(goalId, lessons, { mode: "reinforce", struggling: true })).toEqual({
      stretch: "near",
      earlier: ["A kiosk, asking a clerk about a newspaper.", "A market stall, asking a vendor about apples."],
    });
    expect(situationPlan(goalId, lessons, { mode: "reinforce", struggling: false }).stretch).toBe("new");
    expect(situationPlan(goalId, lessons, { mode: "apply", struggling: false }).stretch).toBe("far");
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
