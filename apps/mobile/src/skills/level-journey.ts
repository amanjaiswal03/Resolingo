import { curriculumLevels, germanCurriculum, LESSON_REVIEW_LISTENING_FRACTION, type CefrLevel, type CurriculumCheckKind } from "@resolingo/shared";
import type { CurriculumMilestone, curriculumProgress } from "./curriculum-progress";

type Path = ReturnType<typeof curriculumProgress>;
type PathAbility = Path["abilities"][number];

/** What each level lets a learner do, in plain words. Shown as the goal they're building toward. */
export const levelDestinations: Record<CefrLevel, { name: string; summary: string }> = {
  A1: { name: "First conversations", summary: "Introduce yourself, order, ask the way and get help." },
  A2: { name: "Everyday errands", summary: "Sort out practical things and make plans with people." },
  B1: { name: "On your own", summary: "Solve problems and explain your choices when plans change." },
  B2: { name: "Real discussions", summary: "Weigh options and explain things clearly at length." },
  C1: { name: "Precise and natural", summary: "Make nuanced points and choose the right tone." },
};

export type JourneyStepKind = "lesson" | CurriculumCheckKind;
export const stepLabels: Record<JourneyStepKind, string> = {
  lesson: "Learn it",
  listen: "Understand it",
  transfer: "Say it",
};

export type JourneyStep = { kind: JourneyStepKind; done: boolean };
export type JourneyAbility = {
  id: string;
  label: string;
  state: "done" | "started" | "new";
  steps: JourneyStep[];
  /** Done steps over all steps, for the ring. */
  fraction: number;
  /** One line saying what moves this ability forward, or when it was reached. */
  hint: string;
  upNext: boolean;
  reachedAt?: number;
};

export type LevelStage = { level: CefrLevel; status: "past" | "current" | "future"; fraction: number };

export type LevelJourney = {
  level: CefrLevel;
  destination: { name: string; summary: string };
  nextLevel?: CefrLevel;
  nextDestination?: { name: string; summary: string };
  stages: LevelStage[];
  abilities: JourneyAbility[];
  unlocked: number;
  total: number;
  /** Step-level progress through this level, so every lesson and review moves the bar. */
  fraction: number;
  goal: { kind: "build" | "settle" | "ready" | "top"; text: string };
};

function lessonTitles(ability: PathAbility, level: CefrLevel) {
  return ability.goals.map((id) => germanCurriculum[level].find((goal) => goal.id === id)?.title).filter((title): title is string => Boolean(title));
}

export function formatReached(at: number) {
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function journeyAbility(ability: PathAbility, level: CefrLevel, milestones: readonly CurriculumMilestone[], focus?: string): JourneyAbility {
  const learned = ability.demonstrated || ability.listening.finished || ability.listening.fraction >= LESSON_REVIEW_LISTENING_FRACTION ||
    Object.values(ability.passed ?? {}).some(Boolean);
  const steps: JourneyStep[] = [
    { kind: "lesson", done: learned },
    ...ability.checks.map((kind) => ({ kind, done: ability.demonstrated || Boolean(ability.passed?.[kind]) })),
  ];
  const doneSteps = steps.filter((step) => step.done).length;
  const reachedAt = milestones.find((milestone) => milestone.id === ability.id && milestone.level === level)?.reachedAt;
  const state = ability.demonstrated ? "done" : doneSteps > 0 || ability.listening.fraction > 0 || ability.tried ? "started" : "new";
  const nextStep = steps.find((step) => !step.done);
  const titles = lessonTitles(ability, level);

  let hint: string;
  if (ability.demonstrated) hint = reachedAt ? `You can do this. Reached ${formatReached(reachedAt)}` : "You can do this";
  else if (nextStep?.kind === "lesson") hint = ability.listening.fraction > 0
    ? `Finish the lesson. ${Math.max(1, Math.min(99, Math.round(ability.listening.fraction * 100)))}% listened`
    : titles[0] ? `Starts with a lesson like “${titles[0]}”` : "Starts with a lesson";
  else if (nextStep?.kind === "listen") hint = "Next: understand it in a review";
  else hint = "Next: say it yourself in a review";

  return {
    // A half-listened lesson shows as part of the first step, so the ring moves while you listen.
    id: ability.id, label: ability.label, state, steps, hint,
    fraction: (doneSteps + (learned ? 0 : ability.listening.fraction)) / steps.length,
    upNext: !ability.demonstrated && ability.label === focus, ...(reachedAt ? { reachedAt } : {}),
  };
}

export function levelJourney(path: Path, level: CefrLevel): LevelJourney {
  const focus = path.nextMilestone ?? path.listeningPractice?.label;
  const abilities = path.abilities.map((ability) => journeyAbility(ability, level, path.milestones, focus));
  // With no review waiting, point at the ability that's furthest along so there's always one clear next thing.
  if (!abilities.some((ability) => ability.upNext)) {
    const candidate = [...abilities].filter((ability) => ability.state !== "done")
      .sort((a, b) => b.fraction - a.fraction)[0];
    if (candidate) candidate.upNext = true;
  }
  const total = abilities.length;
  const unlocked = abilities.filter((ability) => ability.state === "done").length;
  const steps = abilities.flatMap((ability) => ability.steps);
  const settled = unlocked === total && path.retained;
  // Holding back the last sliver until what was learned has stuck keeps "full" meaning "ready".
  const raw = steps.length ? steps.filter((step) => step.done).length / steps.length : 0;
  const fraction = settled ? 1 : Math.min(raw, 0.96);
  const index = curriculumLevels.indexOf(level);
  const stages = curriculumLevels.map((stage, position): LevelStage => position < index ? { level: stage, status: "past", fraction: 1 }
    : position === index ? { level: stage, status: "current", fraction }
    : { level: stage, status: "future", fraction: 0 });
  const nextLevel = path.nextLevel;
  const nextDestination = nextLevel ? levelDestinations[nextLevel] : undefined;

  const goal: LevelJourney["goal"] = !nextLevel
    ? { kind: "top", text: settled ? `You’ve reached the top of the path. Keep reviewing to stay sharp.` : `Unlock all ${total} to complete the path.` }
    : path.ready ? { kind: "ready", text: `You’re ready for ${nextLevel}: ${nextDestination!.name.toLowerCase()}.` }
    : unlocked === total ? { kind: "settle", text: `One more step: show you still remember on a later day, then ${nextLevel} opens.` }
    : { kind: "build", text: `Unlock all ${total} to reach ${nextLevel}: ${nextDestination!.name.toLowerCase()}.` };

  return {
    level, destination: levelDestinations[level], ...(nextLevel && nextDestination ? { nextLevel, nextDestination } : {}),
    stages, abilities, unlocked, total, fraction, goal,
  };
}

/** Milestones grouped by level, newest level first, for the history sheet. */
export function milestonesByLevel(milestones: readonly CurriculumMilestone[]) {
  const groups = new Map<CefrLevel, CurriculumMilestone[]>();
  for (const milestone of [...milestones].sort((a, b) => b.reachedAt - a.reachedAt)) {
    groups.set(milestone.level, [...(groups.get(milestone.level) ?? []), milestone]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => curriculumLevels.indexOf(b) - curriculumLevels.indexOf(a))
    .map(([level, items]) => ({ level, destination: levelDestinations[level], milestones: items }));
}
