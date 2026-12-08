import type { CurriculumCheckKind, CurriculumReviewSignal } from "./curriculum-evidence.js";
import type { CefrLevel } from "./schemas.js";

type Ability = { id: string; label: string; goals: readonly string[]; checks: readonly CurriculumCheckKind[] };

/** Required listening and speaking outcomes. Goals within an outcome are alternate ways to show it. */
export const germanAbilities: Record<CefrLevel, readonly Ability[]> = {
  A1: [
    { id: "introductions", label: "Meet someone and share basic details", goals: ["de-a1-introduce", "de-a1-personal", "de-a1-family"], checks: ["transfer"] },
    { id: "requests", label: "Make a simple request and understand the reply", goals: ["de-a1-price", "de-a1-order"], checks: ["listen", "transfer"] },
    { id: "travel", label: "Find your way and catch times or places", goals: ["de-a1-travel", "de-a1-directions"], checks: ["listen", "transfer"] },
    { id: "routines", label: "Talk briefly about everyday life", goals: ["de-a1-recent", "de-a1-routine"], checks: ["transfer"] },
    { id: "clarify", label: "Ask for help when you miss something", goals: ["de-a1-clarify"], checks: ["transfer"] },
    { id: "needs", label: "Explain a simple need", goals: ["de-a1-missing"], checks: ["transfer"] },
  ],
  A2: [
    { id: "transactions", label: "Exchange practical information", goals: ["de-a2-stock", "de-a2-directions"], checks: ["listen", "transfer"] },
    { id: "arrangements", label: "Agree on a plan or change one", goals: ["de-a2-reschedule", "de-a2-plan"], checks: ["listen", "transfer"] },
    { id: "experience", label: "Describe a familiar experience", goals: ["de-a2-weekend"], checks: ["transfer"] },
  ],
  B1: [
    { id: "problems", label: "Explain a problem and find a solution", goals: ["de-b1-exchange", "de-b1-travel-problem"], checks: ["listen", "transfer"] },
    { id: "plans", label: "Plan together and deal with a change", goals: ["de-b1-plan"], checks: ["listen", "transfer"] },
    { id: "reasons", label: "Give advice or reasons for a choice", goals: ["de-b1-advice", "de-b1-travel-problem"], checks: ["transfer"] },
  ],
  B2: [
    { id: "options", label: "Weigh options and respond to another view", goals: ["de-b2-tradeoff", "de-b2-negotiate"], checks: ["listen", "transfer"] },
    { id: "explain", label: "Explain a process or relay an update clearly", goals: ["de-b2-process", "de-b2-report"], checks: ["listen", "transfer"] },
  ],
  C1: [
    { id: "nuance", label: "Respond to a counterargument or qualify a claim", goals: ["de-c1-concede", "de-c1-qualify"], checks: ["listen", "transfer"] },
    { id: "precision", label: "Explain a complex point precisely", goals: ["de-c1-register", "de-c1-retrospect"], checks: ["listen", "transfer"] },
  ],
};

export type GoalSignals = Partial<Record<string, Partial<Record<CurriculumCheckKind, CurriculumReviewSignal>>>>;

export function germanReadiness(level: CefrLevel, signals: GoalSignals, required: readonly Ability[] = germanAbilities[level]) {
  const abilities = required.map((ability) => {
    const demonstrated = ability.checks.every((kind) =>
      ability.goals.some((goalId) => signals[goalId]?.[kind]?.curriculumEvidence !== undefined));
    const tried = ability.goals.some((goalId) => ability.checks.some((kind) => signals[goalId]?.[kind] !== undefined));
    return { ...ability, demonstrated, tried };
  });
  const retained = abilities.some((ability) => {
    const observations = ability.goals.flatMap((goalId) => ability.checks.flatMap((kind) =>
      signals[goalId]?.[kind]?.curriculumEvidence ?? []));
    if (observations.some((evidence) => evidence.confirmedAt !== undefined)) return true;
    return observations.some((earlier) => observations.some((later) =>
      Boolean(earlier.context && later.context && earlier.context !== later.context) &&
      later.firstPassedAt - earlier.firstPassedAt >= 86_400_000));
  });
  return { abilities, retained, ready: retained && abilities.every((ability) => ability.demonstrated) };
}
