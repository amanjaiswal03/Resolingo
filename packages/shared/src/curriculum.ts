import { curriculumSources } from "./curricula/index.js";
import type { CurriculumCheckKind } from "./curriculum-evidence.js";
import type { CurriculumSlot, LanguageCurriculumSource, ListeningLine } from "./curriculum-source.js";
import { germanAbilities, germanReadiness, type GoalSignals } from "./german-abilities.js";
import { curriculumLevels, germanCurriculum, type CurriculumGoal } from "./german-curriculum.js";
import { germanListening, type ListeningTask } from "./german-listening.js";
import { languageById, type LanguageId } from "./languages.js";
import type { CefrLevel } from "./schemas.js";

export type LevelCurriculum = Record<CefrLevel, readonly CurriculumGoal[]>;
export type CurriculumAbility = { id: string; label: string; goals: readonly string[]; checks: readonly CurriculumCheckKind[] };

export function curriculumPrefix(language: LanguageId | string): string {
  return language.split("-")[0]!.toLowerCase();
}

/** The German goal id is the template id for a slot: de-a1-price is a1-price. */
export function curriculumSlotOf(goalId: string): CurriculumSlot {
  return goalId.replace(/^[a-z]{2,3}-/u, "") as CurriculumSlot;
}

function sourceFor(language: LanguageId): LanguageCurriculumSource | undefined {
  const prefix = curriculumPrefix(language);
  return curriculumSources.find((source) => source.prefix === prefix);
}

/** Only languages with reviewed model lines get a level path. German is the original. */
export function hasCurriculum(language: LanguageId | string | undefined): language is LanguageId {
  if (!language || !(language in languageById)) return false;
  return curriculumPrefix(language) === "de" || sourceFor(language as LanguageId) !== undefined;
}

function plainLabel(language: LanguageId): string {
  return languageById[language].label.replace(/\s*\(.*\)$/u, "");
}

const built = new Map<LanguageId, { goals: LevelCurriculum; listening: Record<string, readonly [ListeningTask, ListeningTask]> }>();

function build(language: LanguageId) {
  const cached = built.get(language);
  if (cached) return cached;
  const source = sourceFor(language);
  if (!source) return undefined;
  const prefix = source.prefix;
  const variant = source.variants?.[language];
  const label = plainLabel(language);
  const goals = Object.fromEntries(curriculumLevels.map((level) => [level, germanCurriculum[level].map((template) => {
    const slot = curriculumSlotOf(template.id);
    const [ruleId, model, transfer, overrides = {}] = variant?.goals?.[slot] ?? source.goals[slot];
    return {
      ...template,
      id: `${prefix}-${slot}`,
      scene: overrides.scene ?? template.scene.replace(/\bGerman\b/gu, label),
      ruleId,
      model: { text: model, english: overrides.english ?? template.model.english },
      transfer: {
        prompt: overrides.prompt ?? template.transfer.prompt,
        text: transfer,
        english: overrides.transferEnglish ?? template.transfer.english,
      },
    } satisfies CurriculumGoal;
  })])) as unknown as LevelCurriculum;
  const listening = Object.fromEntries(Object.entries(germanListening).map(([germanId, tasks]) => {
    const slot = curriculumSlotOf(germanId) as keyof LanguageCurriculumSource["listening"];
    const lines = variant?.listening?.[slot] ?? source.listening[slot];
    const task = (line: ListeningLine, template: ListeningTask): ListeningTask => typeof line === "string"
      ? { ...template, text: line }
      : { text: line.text, prompt: line.prompt ?? template.prompt, options: [...(line.options ?? template.options)] as ListeningTask["options"] };
    return [`${prefix}-${slot}`, [task(lines[0], tasks[0]), task(lines[1], tasks[1])] as const];
  }));
  const result = { goals, listening };
  built.set(language, result);
  return result;
}

export function languageCurriculum(language: LanguageId): LevelCurriculum | undefined {
  if (curriculumPrefix(language) === "de") return germanCurriculum;
  return build(language)?.goals;
}

export function curriculumGoals(language: LanguageId, level: CefrLevel): readonly CurriculumGoal[] {
  return languageCurriculum(language)?.[level] ?? [];
}

export function curriculumGoalById(language: LanguageId, goalId: string | undefined, level: CefrLevel): CurriculumGoal | undefined {
  return curriculumGoals(language, level).find((goal) => goal.id === goalId);
}

export function curriculumListening(language: LanguageId, goalId: string): readonly ListeningTask[] {
  if (curriculumPrefix(language) === "de") return germanListening[goalId] ?? [];
  return build(language)?.listening[goalId] ?? [];
}

/** The same required outcomes for every language, pointing at that language's goal ids. */
export function curriculumAbilities(language: LanguageId, level: CefrLevel): readonly CurriculumAbility[] {
  const prefix = curriculumPrefix(language);
  if (prefix === "de") return germanAbilities[level];
  return germanAbilities[level].map((ability) => ({
    ...ability,
    goals: ability.goals.map((goalId) => `${prefix}-${curriculumSlotOf(goalId)}`),
  }));
}

export function curriculumReadiness(language: LanguageId, level: CefrLevel, signals: GoalSignals) {
  return germanReadiness(level, signals, curriculumAbilities(language, level));
}
