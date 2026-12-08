import { curriculumAbilities, curriculumGoals, curriculumSlotOf } from "./curriculum.js";
import type { GoalSignals } from "./german-abilities.js";
import type { CurriculumGoal } from "./german-curriculum.js";
import type { LanguageId } from "./languages.js";
import { LESSON_REVIEW_LISTENING_FRACTION } from "./lesson-listening.js";
import type { CefrLevel } from "./schemas.js";

export type CurriculumLessonType = "conversation" | "grammar";
export type CurriculumMode = "introduce" | "reinforce" | "apply";
export type CurriculumLessonEvidence = {
  goalId: string;
  type: CurriculumLessonType;
  completed: boolean;
  createdAt: number;
  variant?: 0 | 1 | undefined;
  listeningFraction?: number;
};

/** Give learners language they can reuse before introducing a denser version of the task. */
const buildsOn: Readonly<Record<string, readonly string[]>> = {
  "a1-recent": ["a1-family", "a1-routine"],
  "a1-routine": ["a1-personal"],
  "a1-travel": ["a1-directions"],
  "a1-missing": ["a1-family"],
  "a2-reschedule": ["a2-plan"],
};

function foundationsOf(goalId: string): string[] {
  const prefix = goalId.slice(0, goalId.length - curriculumSlotOf(goalId).length);
  return (buildsOn[curriculumSlotOf(goalId)] ?? []).map((slot) => prefix + slot);
}

function randomFrom(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  return (hash >>> 0) / 4294967296;
}

export function planGermanLesson(input: Omit<Parameters<typeof planCurriculumLesson>[0], "language">) {
  return planCurriculumLesson({ ...input, language: "de-DE" });
}

export function planCurriculumLesson(input: {
  language: LanguageId;
  level: CefrLevel;
  type: CurriculumLessonType;
  lessons: readonly CurriculumLessonEvidence[];
  signals: GoalSignals;
  seed: string;
  now: number;
  goalId?: string;
}): { goal: CurriculumGoal; mode: CurriculumMode; variant: 0 | 1 } {
  const { language, level, type, lessons, signals, seed, now } = input;
  const goals = curriculumGoals(language, level);
  const abilities = curriculumAbilities(language, level);
  const other = type === "grammar" ? "conversation" : "grammar";
  const recent = [...lessons].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3);
  const coverage = (lesson: CurriculumLessonEvidence) => lesson.listeningFraction ?? (lesson.completed ? 1 : 0);
  const encountered = new Set(lessons.filter((lesson) => coverage(lesson) >= LESSON_REVIEW_LISTENING_FRACTION).map((lesson) => lesson.goalId));
  const candidates = goals.map((goal) => {
    const matching = lessons.filter((lesson) => lesson.goalId === goal.id);
    const sameType = matching.filter((lesson) => lesson.type === type);
    const practice = sameType.reduce((best, lesson) => Math.max(best, coverage(lesson)), 0);
    const practised = practice >= LESSON_REVIEW_LISTENING_FRACTION;
    const paired = matching.some((lesson) => lesson.type === other && coverage(lesson) >= LESSON_REVIEW_LISTENING_FRACTION);
    const unplayed = sameType.some((lesson) => !lesson.completed && coverage(lesson) === 0);
    const strengths = signals[goal.id];
    const checks = [strengths?.listen, strengths?.transfer];
    const due = checks.some((check) => check !== undefined && check.dueAt <= now);
    const struggling = checks.some((check) => check !== undefined && check.lastRating !== "got-it");
    const independent = checks.some((check) => check?.curriculumEvidence !== undefined);
    const fillsGap = abilities.some((ability) => ability.goals.includes(goal.id) &&
      ability.checks.some((kind) => !ability.goals.some((id) => signals[id]?.[kind]?.curriculumEvidence)));
    const repetition = recent.reduce((penalty, entry, index) => {
      if (entry.goalId === goal.id && entry.type === type) return penalty + (index === 0 ? 8 : 4);
      const earlier = goals.find((item) => item.id === entry.goalId);
      return penalty + (earlier && earlier.id !== goal.id && earlier.skill === goal.skill ? 1 : 0);
    }, 0);
    // Expand coverage, pair useful patterns with familiar situations, then target due gaps.
    // Small seeded jitter varies equivalent choices and is stable across transaction retries.
    const foundationGap = practised || paired || independent ? 0 : foundationsOf(goal.id)
      .filter((id) => !encountered.has(id) && !signals[id]?.transfer?.curriculumEvidence).length;
    const score = (1 - practice) * 6 + (paired && !practised ? 4 : 0) + (fillsGap ? 3 : 0)
      + (due ? struggling ? 10 : 3 : 0) - (unplayed ? 7 : 0) - repetition - foundationGap * 3
      + randomFrom(`${seed}:${goal.id}`) * 3;
    const mode: CurriculumMode = !practised && !paired && !struggling ? "introduce" : independent && !struggling ? "apply" : "reinforce";
    const baseline = randomFrom(`${seed}:${goal.id}:scene`) < 0.5 ? 0 : 1;
    const lastVariant = matching.filter((lesson) => lesson.type === type)
      .sort((a, b) => b.createdAt - a.createdAt)[0]?.variant;
    const variant: 0 | 1 = lastVariant === undefined ? baseline : lastVariant === 0 ? 1 : 0;
    return { goal, mode, variant, score };
  });
  const selected = candidates.find(({ goal }) => goal.id === input.goalId)
    ?? candidates.reduce((best, candidate) => candidate.score > best.score ? candidate : best);
  return { goal: selected.goal, mode: selected.mode, variant: selected.variant };
}
