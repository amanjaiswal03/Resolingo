import { curriculumCheckId, germanAbilities, germanCurriculum, germanListening } from "@resolingo/shared";
import { describe, expect, it } from "vitest";
import type { CurriculumLesson } from "@/services/lessons";
import { curriculumProgress } from "./curriculum-progress";
import { scheduleReview, type ProgressByCard } from "./model";

const pair = { nativeLanguage: "en-US", targetLanguage: "de-DE" } as const;
const DAY = 86_400_000;
const now = 30 * DAY;

const id = (goalId: string, kind: "listen" | "transfer") => curriculumCheckId(goalId, pair.nativeLanguage, pair.targetLanguage, kind);
const gotIt = scheduleReview(undefined, { attemptId: "attempt", now: now - 4 * DAY, mode: "recall", rating: "got-it" });

function lesson(goalId: string, type: "conversation" | "grammar" = "conversation"): CurriculumLesson {
  const listening = germanListening[goalId]?.map((task, index) => ({ ...task, audioPath: `clip-${index}.wav` }));
  return {
    id: goalId + type, goalId, type, completed: true, createdAt: "2026-01-01", updatedAt: "2026-01-01",
    curriculumReview: { prompt: "Respond to the situation.", translation: "A model answer.", ...(listening ? { listening } : {}) },
  };
}

describe("German path evidence", () => {
  it("credits partial listening to its milestone and makes checks available after a substantial listen", () => {
    const active = { ...lesson("de-a1-travel"), completed: false };
    const playback = { [active.id]: { positionMs: 200_000, durationMs: 300_000, updatedAt: now, listenedMs: 75_000 } };
    const path = curriculumProgress("A1", pair, [active], {}, now, playback);
    expect(path.listeningPractice).toMatchObject({ id: "travel", practised: true, listening: { fraction: 0.25, finished: false } });
    expect(path.checks).toEqual([]);
    expect(path.currentMilestones).toEqual([]);
    expect(path.ready).toBe(false);

    playback[active.id]!.listenedMs = 180_000;
    expect(curriculumProgress("A1", pair, [active], {}, now, playback).checks).toHaveLength(2);
    expect(curriculumProgress("A1", pair, [{ ...active, completed: true }], {}, now, {
      [active.id]: { ...playback[active.id]!, positionMs: 0, listenedMs: 0 },
    }).listeningPractice).toBeUndefined();
  });

  it("uses completed lessons to offer new checks without counting coverage as a demonstrated skill", () => {
    const lessons = germanCurriculum.A1.flatMap(({ id }) => [lesson(id), lesson(id, "grammar")]);
    const path = curriculumProgress("A1", pair, lessons, {}, now);
    expect(path.ready).toBe(false);
    expect(path.abilities.every((ability) => ability.practised && !ability.demonstrated)).toBe(true);
    expect(path.currentMilestones).toEqual([]);
    expect(path.checks).toHaveLength(2);
    expect(path.dueChecks).toBeGreaterThan(path.checks.length);
  });

  it("accepts independent mixed evidence across all the essential abilities and delayed transfer", () => {
    const progress: ProgressByCard = {};
    for (const ability of germanAbilities.A1) {
      for (const kind of ability.checks) {
        const goal = ability.goals[0]!;
        progress[id(goal, kind)] = { ...gotIt, curriculumEvidence: { firstPassedAt: now - 4 * DAY, context: kind } };
      }
    }
    expect(curriculumProgress("A1", pair, [], progress, now).ready).toBe(false);
    const key = id("de-a1-travel", "listen");
    progress[key] = { ...gotIt, curriculumEvidence: { firstPassedAt: now - 6 * DAY, confirmedAt: now - 4 * DAY, context: "train" } };
    expect(curriculumProgress("A1", pair, [], progress, now)).toMatchObject({ ready: true, retained: true, nextLevel: "A2" });
    delete progress[id("de-a1-clarify", "transfer")];
    expect(curriculumProgress("A1", pair, [], progress, now).ready).toBe(false);
  });

  it("brings back an actual different listening prompt when due", () => {
    const goal = "de-a1-travel";
    const first = germanListening[goal]![0];
    const second = germanListening[goal]![1];
    const progress = { [id(goal, "listen")]: { ...gotIt, curriculumEvidence: { firstPassedAt: now - 4 * DAY, context: first.text } } };
    expect(curriculumProgress("A1", pair, [lesson(goal)], progress, now).checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: id(goal, "listen"), target: second.text }),
    ]));
    const beforeDue = curriculumProgress("A1", pair, [lesson(goal)], progress, gotIt.dueAt - 1);
    expect(beforeDue.checks.some((card) => card.id === id(goal, "listen"))).toBe(false);
    expect(beforeDue).toMatchObject({ dueChecks: 1, scheduledChecks: 1, nextMilestone: "Find your way and catch times or places" });
  });

  it("keeps earlier achievements visible from review evidence alone, scoped to the current language pair", () => {
    const goal = "de-a1-introduce";
    const progress = { [id(goal, "transfer")]: { ...gotIt, curriculumEvidence: { firstPassedAt: now - 4 * DAY, context: "intro" } } };
    const path = curriculumProgress("A2", pair, [], progress, now);
    expect(path.abilities.some((ability) => ability.demonstrated)).toBe(false);
    expect(path.milestones).toEqual([
      expect.objectContaining({ level: "A1", id: "introductions", reachedAt: now - 4 * DAY }),
    ]);
    expect(curriculumProgress("A2", { ...pair, nativeLanguage: "es-ES" }, [], progress, now).milestones).toEqual([]);
  });

  it("highlights the most recently earned milestone, dated by the first time all its checks passed", () => {
    const correct = (daysAgo: number) => ({ ...gotIt, curriculumEvidence: { firstPassedAt: now - daysAgo * DAY, context: "review" } });
    const progress = {
      [id("de-a1-introduce", "transfer")]: correct(5),
      [id("de-a1-travel", "listen")]: correct(8),
      [id("de-a1-directions", "transfer")]: correct(2),
      [id("de-a1-travel", "transfer")]: correct(4),
      [id("de-a1-order", "transfer")]: correct(1),
    };
    const path = curriculumProgress("A1", pair, [], progress, now);
    expect(path.currentMilestones).toEqual([
      expect.objectContaining({ id: "travel", reachedAt: now - 4 * DAY }),
      expect.objectContaining({ id: "introductions", reachedAt: now - 5 * DAY }),
    ]);
  });
});
