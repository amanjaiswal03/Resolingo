import { curriculumCheckId, curriculumLevels, germanCurriculum, germanReadiness, isEnglish, lessonListeningFraction, LESSON_REVIEW_LISTENING_FRACTION, type CefrLevel, type CurriculumCheckKind, type GoalSignals } from "@resolingo/shared";
import type { ProgressMap } from "@/playback/lesson-progress";
import type { CurriculumLesson } from "@/services/lessons";
import { curriculumReviewCard, reviewIsDue, type LanguagePair, type ProgressByCard, type SkillCard } from "./model";

const ONE_DAY_MS = 86_400_000;

export type CurriculumMilestone = { id: string; label: string; level: CefrLevel; reachedAt: number };

function earnedMilestones(level: CefrLevel, abilities: ReturnType<typeof germanReadiness>["abilities"], signals: GoalSignals): CurriculumMilestone[] {
  return abilities.filter((ability) => ability.demonstrated).map((ability) => {
    // The milestone is earned when its last required check is first passed.
    const firstPasses = ability.checks.map((kind) => Math.min(...ability.goals.flatMap((id) =>
      signals[id]?.[kind]?.curriculumEvidence?.firstPassedAt ?? [])));
    return { id: ability.id, label: ability.label, level, reachedAt: Math.max(...firstPasses) };
  });
}

export function curriculumProgress(level: CefrLevel, pair: LanguagePair, lessons: readonly CurriculumLesson[], reviews: ProgressByCard, now: number, playback: ProgressMap = {}) {
  const levelIndex = curriculumLevels.indexOf(level);
  const nextLevel: CefrLevel | undefined = curriculumLevels[levelIndex + 1];
  const checkId = (goalId: string, kind: CurriculumCheckKind) =>
    curriculumCheckId(goalId, pair.nativeLanguage, pair.targetLanguage, kind);
  const signalsForLevel = (target: CefrLevel) => Object.fromEntries(germanCurriculum[target].map(({ id }) => {
    const listen = reviews[checkId(id, "listen")];
    const transfer = reviews[checkId(id, "transfer")];
    return [id, { ...(listen ? { listen } : {}), ...(transfer ? { transfer } : {}) }] as const;
  }));
  const signals = signalsForLevel(level);
  const practice = lessons.map((lesson) => {
    const progress = playback[lesson.id];
    return {
      lesson,
      fraction: lessonListeningFraction(progress, lesson.completed),
      updatedAt: Math.max(progress?.updatedAt ?? 0, Date.parse(lesson.updatedAt) || 0),
    };
  });
  const candidates: SkillCard[] = [];
  let scheduledChecks = 0;

  for (const goal of germanCurriculum[level]) {
    const usable = practice.filter(({ lesson, fraction }) => lesson.goalId === goal.id && fraction >= LESSON_REVIEW_LISTENING_FRACTION)
      .map(({ lesson }) => lesson);
    if (!usable.length) continue;
    const { listen, transfer } = signals[goal.id] ?? {};

    const review = usable.find((lesson) => lesson.curriculumReview)?.curriculumReview ??
      (isEnglish(pair.nativeLanguage) ? { prompt: goal.transfer.prompt, translation: goal.transfer.english } : undefined);
    if (review) {
      if (reviewIsDue(transfer, now)) candidates.push(curriculumReviewCard(goal, review, pair));
      else scheduledChecks += 1;
    }

    const listening = usable.flatMap((lesson) => lesson.curriculumReview?.listening ?? []).filter((task) => task.audioPath);
    const earlier = listen?.curriculumEvidence;
    const varied = earlier && now - earlier.firstPassedAt >= ONE_DAY_MS
      ? listening.find((task) => task.text !== earlier.context)
      : undefined;
    const task = varied ?? listening.find((item) => item.text === earlier?.context) ?? listening[0];
    const answer = task?.options[0];
    if (task?.audioPath && answer) {
      if (reviewIsDue(listen, now)) candidates.push({
        id: checkId(goal.id, "listen"), curriculumGoalId: goal.id, target: task.text, meaning: answer,
        audioPath: task.audioPath, prompt: task.prompt, listeningOptions: task.options,
      });
      else scheduledChecks += 1;
    }
  }

  const readiness = germanReadiness(level, signals);
  const abilityForCheck = (card: SkillCard) => {
    const kind = card.listeningOptions ? "listen" : "transfer";
    const goalId = card.curriculumGoalId;
    return readiness.abilities.find((ability) => goalId && ability.goals.includes(goalId) && ability.checks.includes(kind) &&
      !ability.goals.some((id) => signals[id]?.[kind]?.curriculumEvidence));
  };
  const duePriority = (card: SkillCard): number => {
    const status = reviews[card.id];
    if (abilityForCheck(card)) return status ? 0 : 1;
    if (!readiness.retained && status?.curriculumEvidence && card.listeningOptions) return 2;
    if (status?.lastRating === "forgot" || status?.lastRating === "almost") return 3;
    return 4;
  };
  const sorted = candidates.sort((a, b) => duePriority(a) - duePriority(b) ||
    (reviews[a.id]?.dueAt ?? now) - (reviews[b.id]?.dueAt ?? now));
  const first = sorted[0];
  const second = sorted.find((card) => card.curriculumGoalId !== first?.curriculumGoalId) ?? sorted[1];
  const priorMilestones = curriculumLevels.slice(0, levelIndex).flatMap((earlierLevel) => {
    const earlierSignals = signalsForLevel(earlierLevel);
    return earnedMilestones(earlierLevel, germanReadiness(earlierLevel, earlierSignals).abilities, earlierSignals);
  });
  const milestones = [...earnedMilestones(level, readiness.abilities, signals), ...priorMilestones]
    .sort((a, b) => b.reachedAt - a.reachedAt);
  const abilities = readiness.abilities.map((ability) => {
    const related = practice.filter(({ lesson, fraction }) => fraction > 0 && ability.goals.includes(lesson.goalId));
    const best = related.reduce((highest, { fraction }) => Math.max(highest, fraction), 0);
    const updatedAt = related.reduce((latest, entry) => Math.max(latest, entry.updatedAt), 0);
    const finished = related.some(({ lesson, fraction }) => fraction === 1 || (lesson.completed && fraction >= 0.9));
    const passed = Object.fromEntries(ability.checks.map((kind) =>
      [kind, ability.goals.some((id) => signals[id]?.[kind]?.curriculumEvidence !== undefined)])) as Partial<Record<CurriculumCheckKind, boolean>>;
    return { ...ability, passed, practised: ability.tried || best > 0, listening: { fraction: best, finished, updatedAt } };
  });
  const listeningPractice = abilities.filter((ability) => !ability.demonstrated && ability.listening.fraction > 0)
    .sort((a, b) => b.listening.updatedAt - a.listening.updatedAt)[0];
  return {
    abilities,
    listeningPractice,
    retained: readiness.retained,
    ready: readiness.ready && Boolean(nextLevel),
    dueChecks: sorted.length,
    scheduledChecks,
    checks: [first, second].filter((card): card is SkillCard => Boolean(card)),
    currentMilestones: milestones.filter((milestone) => milestone.level === level),
    milestones,
    nextMilestone: first ? abilityForCheck(first)?.label : undefined,
    nextLevel,
  };
}
