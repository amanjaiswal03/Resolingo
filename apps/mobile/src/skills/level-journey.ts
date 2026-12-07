import {
  conversationSkills, curriculumLevels, grammarTopics, vocabularyCategoryLabels,
  type CefrLevel, type ConversationSkill, type LanguageId, type VocabularyCategory,
} from "@resolingo/shared";
import { grammarGoals, type GrammarGoal } from "./goals";
import { MASTERY_LEVELS, masteryLevel, progressForCard, type MasteryLevel, type ProgressByCard, type SkillCard, type Skills } from "./model";

/** What each level lets a learner do, in plain words. Shown as the goal they're building toward. */
export const levelDestinations: Record<CefrLevel, { name: string; summary: string }> = {
  A1: { name: "First conversations", summary: "Introduce yourself, order, find your way and get help." },
  A2: { name: "Everyday errands", summary: "Sort out practical things and make plans with people." },
  B1: { name: "On your own", summary: "Solve problems and explain your choices when plans change." },
  B2: { name: "Real discussions", summary: "Weigh options and explain things clearly at length." },
  C1: { name: "Precise and natural", summary: "Make nuanced points and choose the right tone." },
};

export type SkillKind = "words" | "grammar" | "conversation";
export const skillKindLabels: Record<SkillKind, string> = { words: "Words", grammar: "Grammar", conversation: "Conversation" };

type MilestoneRecipe = {
  id: string;
  label: string;
  conversation: readonly ConversationSkill[];
  grammar: readonly GrammarGoal[];
  words: readonly VocabularyCategory[];
};

/**
 * Real-world abilities per level. Each one is built from the learner's words,
 * grammar and conversation skills, whichever lessons they came from, so many
 * lessons can feed one milestone and one lesson can feed several.
 */
export const levelMilestones: Record<CefrLevel, readonly MilestoneRecipe[]> = {
  A1: [
    { id: "a1-introduce", label: "Introduce yourself", conversation: ["meet-people"], grammar: ["verbs", "questions"], words: ["people", "conversation"] },
    { id: "a1-order", label: "Order food and drinks", conversation: ["order-food"], grammar: ["agreement", "modals"], words: ["food"] },
    { id: "a1-shop", label: "Shop and pay", conversation: ["shop-and-pay"], grammar: ["questions", "agreement"], words: ["shopping", "time"] },
    { id: "a1-way", label: "Find your way around", conversation: ["get-around"], grammar: ["questions", "future"], words: ["travel", "time"] },
    { id: "a1-day", label: "Talk about your day", conversation: ["everyday", "meet-people"], grammar: ["verbs", "past"], words: ["home", "actions"] },
    { id: "a1-help", label: "Ask for help when you’re stuck", conversation: ["ask-for-help"], grammar: ["questions", "negation"], words: ["conversation"] },
  ],
  A2: [
    { id: "a2-plans", label: "Make and change plans", conversation: ["make-plans"], grammar: ["modals", "future"], words: ["time", "actions"] },
    { id: "a2-appointments", label: "Book and handle appointments", conversation: ["handle-appointments"], grammar: ["modals", "questions"], words: ["health", "time"] },
    { id: "a2-past", label: "Describe what you did", conversation: ["meet-people", "everyday"], grammar: ["past"], words: ["actions", "descriptions"] },
    { id: "a2-needs", label: "Explain what you need", conversation: ["shop-and-pay", "handle-appointments"], grammar: ["modals", "agreement"], words: ["shopping", "descriptions"] },
  ],
  B1: [
    { id: "b1-problem", label: "Sort out a problem", conversation: ["handle-appointments", "ask-for-help"], grammar: ["connections", "past"], words: ["health", "shopping"] },
    { id: "b1-reasons", label: "Give reasons and opinions", conversation: ["make-plans", "everyday"], grammar: ["connections", "modals"], words: ["descriptions", "work"] },
    { id: "b1-story", label: "Tell a story from your life", conversation: ["meet-people"], grammar: ["past", "connections"], words: ["actions", "people"] },
  ],
  B2: [
    { id: "b2-debate", label: "Weigh pros and cons", conversation: ["make-plans"], grammar: ["connections", "hypotheticals"], words: ["work", "descriptions"] },
    { id: "b2-explain", label: "Explain how something works", conversation: ["handle-appointments"], grammar: ["verbs", "connections"], words: ["work", "home"] },
  ],
  C1: [
    { id: "c1-argue", label: "Argue a point with nuance", conversation: ["make-plans"], grammar: ["hypotheticals", "connections"], words: ["descriptions"] },
    { id: "c1-tone", label: "Adapt your tone to the situation", conversation: ["handle-appointments", "meet-people"], grammar: ["sentences", "modals"], words: ["work", "conversation"] },
  ],
};

/**
 * How many items a part needs before it can read as fully strong. A handful of
 * mastered phrases shouldn't fill a milestone, so breadth counts as well as strength.
 */
const BREADTH: Record<SkillKind, number> = { words: 12, grammar: 8, conversation: 8 };
/** Later levels ask for more of the same skills, so A1 practice doesn't make B1 look nearly done. */
const LEVEL_BREADTH: Record<CefrLevel, number> = { A1: 1, A2: 1.75, B1: 2.5, B2: 3.5, C1: 4.5 };

export type SkillPart = {
  kind: SkillKind;
  /** 0 to 1: strength of what's known, scaled down while there's still little of it. */
  strength: number;
  items: number;
  /** The skill in this part that most needs practice, by its library name. */
  weakest?: string;
};

export type MilestoneStrength = {
  id: string;
  label: string;
  level: CefrLevel;
  /** 0 to 1 overall, the mean of its three parts. */
  strength: number;
  band: MasteryLevel;
  /** Weakest and strongest part, so the bar can show the spread. */
  range: [number, number];
  parts: SkillPart[];
  started: boolean;
  hint: string;
  upNext: boolean;
};

export const bandName = (band: MasteryLevel) => band === 0 ? "Not started" : MASTERY_LEVELS[band];

/** Same scale as a skill's strength: Learning from the first item, then a quarter per step. */
export function strengthBand(strength: number, started: boolean): MasteryLevel {
  if (!started) return 0;
  return Math.max(1, Math.min(4, Math.floor(strength * 4 + 1e-9))) as MasteryLevel;
}

type Group = { id: string; title: string; cards: readonly SkillCard[] };

function part(kind: SkillKind, groups: readonly Group[], progress: ProgressByCard, level: CefrLevel): SkillPart {
  const cards = new Map<string, SkillCard>();
  for (const group of groups) for (const card of group.cards) cards.set(card.id, card);
  let total = 0;
  for (const card of cards.values()) total += masteryLevel(progressForCard(card, progress));
  const items = cards.size;
  const strength = total / (4 * Math.max(items, Math.round(BREADTH[kind] * LEVEL_BREADTH[level])));
  const weakest = groups.map((group) => {
    const levels = group.cards.map((card) => masteryLevel(progressForCard(card, progress)));
    return { title: group.title, score: levels.reduce((sum: number, value) => sum + value, 0) / (4 * Math.max(levels.length, 1)) };
  }).sort((a, b) => a.score - b.score)[0]?.title;
  return { kind, strength, items, ...(weakest ? { weakest } : {}) };
}

type SourceGroup = { id: string; title: string; cards: SkillCard[]; reviewCards?: SkillCard[] };

function groupsFor(recipe: MilestoneRecipe, skills: Skills) {
  const pick = (source: readonly SourceGroup[], ids: readonly string[]): Group[] => ids.flatMap((id) => {
    const group = source.find((item) => item.id === id);
    return group ? [{ id, title: group.title, cards: group.reviewCards ?? group.cards }] : [];
  });
  return {
    words: pick(skills.wordGroups, recipe.words),
    grammar: pick(skills.grammar, recipe.grammar),
    conversation: pick(skills.conversations, recipe.conversation),
  };
}

function partName(kind: SkillKind, recipe: MilestoneRecipe) {
  return kind === "words" ? vocabularyCategoryLabels[recipe.words[0]!]
    : kind === "grammar" ? grammarGoals[recipe.grammar[0]!] : conversationSkills[recipe.conversation[0]!];
}

function hintFor(parts: SkillPart[], recipe: MilestoneRecipe, band: MasteryLevel): string {
  if (!parts.some((item) => item.items > 0)) return `Grows from lessons on ${conversationSkills[recipe.conversation[0]!].toLowerCase()}`;
  if (band === 4) return "You can do this with confidence";
  const missing = parts.find((item) => item.items === 0);
  if (missing) return `Needs ${skillKindLabels[missing.kind].toLowerCase()}: ${partName(missing.kind, recipe).toLowerCase()}`;
  const weakest = [...parts].sort((a, b) => a.strength - b.strength)[0]!;
  return `Strengthen ${skillKindLabels[weakest.kind].toLowerCase()}: ${(weakest.weakest ?? partName(weakest.kind, recipe)).toLowerCase()}`;
}

export function milestoneStrengths(level: CefrLevel, skills: Skills, progress: ProgressByCard): MilestoneStrength[] {
  return levelMilestones[level].map((recipe) => {
    const groups = groupsFor(recipe, skills);
    const parts = (["words", "grammar", "conversation"] as const).map((kind) => part(kind, groups[kind], progress, level));
    const started = parts.some((item) => item.items > 0);
    const strength = parts.reduce((sum, item) => sum + item.strength, 0) / parts.length;
    const band = strengthBand(strength, started);
    const values = parts.map((item) => item.strength);
    return {
      id: recipe.id, label: recipe.label, level, strength, band, started, parts,
      range: [Math.min(...values), Math.max(...values)], hint: hintFor(parts, recipe, band), upNext: false,
    };
  });
}

export type LevelStage = { level: CefrLevel; status: "past" | "current" | "future"; fraction: number };

export type LevelJourney = {
  level: CefrLevel;
  destination: { name: string; summary: string };
  nextLevel?: CefrLevel;
  stages: LevelStage[];
  milestones: MilestoneStrength[];
  /** Milestones at Strong or better. */
  strong: number;
  total: number;
  fraction: number;
  goal: string;
};

export function levelJourney(level: CefrLevel, skills: Skills, progress: ProgressByCard): LevelJourney {
  const milestones = milestoneStrengths(level, skills, progress);
  // One clear next thing: the started milestone closest to its next step, else the first not started.
  const open = milestones.filter((item) => item.band < 4);
  const toNextBand = (item: MilestoneStrength) => 1 - ((item.strength * 4) % 1);
  const focus = open.filter((item) => item.started).sort((a, b) => toNextBand(a) - toNextBand(b))[0] ?? open[0];
  if (focus) focus.upNext = true;
  const total = milestones.length;
  const fraction = total ? milestones.reduce((sum, item) => sum + item.strength, 0) / total : 0;
  const index = curriculumLevels.indexOf(level);
  const stages = curriculumLevels.map((stage, position): LevelStage => ({
    level: stage,
    status: position < index ? "past" : position === index ? "current" : "future",
    fraction: position < index ? 1 : position === index ? fraction : 0,
  }));
  const nextLevel: CefrLevel | undefined = curriculumLevels[index + 1];
  const strong = milestones.filter((item) => item.band >= 3).length;
  const goal = nextLevel
    ? `Bring all ${total} to Strong to be ready for ${nextLevel}: ${levelDestinations[nextLevel].name.toLowerCase()}.`
    : `Bring all ${total} to Strong to complete the path.`;
  return { level, destination: levelDestinations[level], ...(nextLevel ? { nextLevel } : {}), stages, milestones, strong, total, fraction, goal };
}

/** Every level with its milestones, for the all-levels sheet. */
export function allLevels(skills: Skills, progress: ProgressByCard) {
  return curriculumLevels.map((level) => ({ level, destination: levelDestinations[level], milestones: milestoneStrengths(level, skills, progress) }));
}

export type LevelRequirement = { id: "strength" | "grammar" | "checks" | "retained"; label: string; done: boolean; detail?: string };

export type GrammarTopicStrength = { id: string; title: string; band: MasteryLevel; strength: number; examples: number };

/**
 * Every grammar topic the level's syllabus lists for this language, with how
 * strong its taught examples are. A topic only counts once its examples reach
 * Strong, which takes spaced reviews, not just a lesson.
 */
export function grammarCoverage(level: CefrLevel, language: LanguageId, skills: Skills, progress: ProgressByCard): GrammarTopicStrength[] {
  const cards = new Map(skills.cards.map((card) => [card.id, card]));
  const patterns = skills.grammar.flatMap((group) => group.patterns ?? []);
  return grammarTopics(language, level).map((topic) => {
    const ids = new Set(patterns.filter((pattern) => pattern.id === topic.id).flatMap((pattern) => pattern.cardIds ?? []));
    const examples = [...ids].flatMap((id) => cards.get(id) ?? []);
    const total = examples.reduce((sum, card) => sum + masteryLevel(progressForCard(card, progress)), 0);
    const strength = examples.length ? total / (4 * examples.length) : 0;
    return { id: topic.id, title: topic.title, examples: examples.length, strength, band: strengthBand(strength, examples.length > 0) };
  });
}

/** What the official checks report for this level, from the German review path. */
export type OfficialChecks = { demonstrated: number; total: number; retained: boolean; ready: boolean };

/**
 * Moving up asks for all of it: every grammar topic in the level's syllabus at Strong,
 * every ability at Strong from spaced reviews, the
 * level's listening and speaking checks (calibrated to the official curriculum)
 * passed on your own, and something still remembered on a later day.
 * Without official checks for a language, the app never suggests moving up.
 */
export function levelReadiness(journey: LevelJourney, grammar: readonly GrammarTopicStrength[], official: OfficialChecks | null) {
  const strongGrammar = grammar.filter((topic) => topic.band >= 3).length;
  const requirements: LevelRequirement[] = [{
    id: "grammar", label: `Learn every ${journey.level} grammar topic and make it Strong`,
    done: grammar.length > 0 && strongGrammar === grammar.length, detail: `${strongGrammar} of ${grammar.length}`,
  }, {
    id: "strength", label: `Bring all ${journey.total} abilities to Strong`, done: journey.strong === journey.total,
    detail: `${journey.strong} of ${journey.total}`,
  }];
  if (official) {
    requirements.push({
      id: "checks", label: `Pass the ${journey.level} listening and speaking checks in reviews`,
      done: official.demonstrated === official.total && official.total > 0, detail: `${official.demonstrated} of ${official.total}`,
    }, {
      id: "retained", label: "Show you still remember on a later day", done: official.retained,
    });
  }
  const ready = Boolean(official && journey.nextLevel && official.ready && requirements.every((item) => item.done));
  return { requirements, ready };
}
