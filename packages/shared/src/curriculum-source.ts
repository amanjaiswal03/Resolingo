import type { LanguageId } from "./languages.js";
import type { CefrLevel } from "./schemas.js";

/**
 * The communicative goals every language's level path covers, named by level and task.
 * German defined them first (german-curriculum.ts); each other language supplies its own
 * model and transfer lines and ties each goal to a grammar point from its own syllabus.
 */
export const curriculumSlots = [
  "a1-introduce", "a1-price", "a1-order", "a1-travel", "a1-recent", "a1-directions",
  "a1-routine", "a1-clarify", "a1-personal", "a1-family", "a1-missing",
  "a2-stock", "a2-reschedule", "a2-directions", "a2-weekend", "a2-plan",
  "b1-exchange", "b1-plan", "b1-travel-problem", "b1-advice",
  "b2-tradeoff", "b2-negotiate", "b2-process", "b2-report",
  "c1-concede", "c1-qualify", "c1-register", "c1-retrospect",
] as const;
export type CurriculumSlot = typeof curriculumSlots[number];

/** Goals with a listening check. Each needs two original listening texts per language. */
export const listeningSlots = [
  "a1-price", "a1-order", "a1-travel", "a1-directions",
  "a2-stock", "a2-directions", "a2-reschedule", "a2-plan",
  "b1-exchange", "b1-travel-problem", "b1-plan",
  "b2-tradeoff", "b2-negotiate", "b2-process", "b2-report",
  "c1-concede", "c1-qualify", "c1-register", "c1-retrospect",
] as const satisfies readonly CurriculumSlot[];
export type ListeningSlot = typeof listeningSlots[number];

/** The broad ability a grammar point serves, used to group topics on the Skills tab. */
export const grammarAreas = [
  "sentences", "questions", "verbs", "negation", "past", "agreement", "modals", "future", "connections", "hypotheticals",
] as const;
export type GrammarArea = typeof grammarAreas[number];

/** One grammar point in a language's level syllabus. */
export type GrammarCatalogRow = {
  id: string;
  area?: GrammarArea;
  title: string;
  focus: string;
  insight?: string;
  forms?: string;
  pitfall?: string;
};
export type GrammarCatalog = Record<CefrLevel, GrammarCatalogRow[]>;

/** A compact catalog row: area, id, title, focus, and the mistake to head off. */
export function topic(area: GrammarArea, id: string, title: string, focus: string, pitfall?: string): GrammarCatalogRow {
  return { id, area, title, focus, ...(pitfall ? { pitfall } : {}) };
}

/** English wording that differs from the shared goal because this language says it differently. */
export type GoalOverrides = { english?: string; transferEnglish?: string; prompt?: string; scene?: string };
/** [grammar rule id, model line, transfer answer, overrides]. */
export type GoalLines = readonly [ruleId: string, model: string, transfer: string, overrides?: GoalOverrides];
/** A listening text that keeps the shared English question and options, or replaces them. */
export type ListeningLine = string | { text: string; prompt?: string; options?: readonly [string, string, string] };

export type LanguageCurriculumSource = {
  /** Language code without the region, also the goal id prefix: es for es-ES and es-MX. */
  prefix: string;
  grammar: GrammarCatalog;
  goals: Record<CurriculumSlot, GoalLines>;
  listening: Record<ListeningSlot, readonly [ListeningLine, ListeningLine]>;
  /** Regional wording, such as prices in pesos for es-MX. */
  variants?: Partial<Record<LanguageId, {
    goals?: Partial<Record<CurriculumSlot, GoalLines>>;
    listening?: Partial<Record<ListeningSlot, readonly [ListeningLine, ListeningLine]>>;
  }>>;
};
