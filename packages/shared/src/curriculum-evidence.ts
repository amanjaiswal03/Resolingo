import type { LanguageId } from "./languages.js";

export type CurriculumCheckKind = "listen" | "transfer";
export type CurriculumEvidence = { firstPassedAt: number; confirmedAt?: number; context?: string };
export type CurriculumReviewSignal = {
  lastRating: "got-it" | "almost" | "forgot";
  reviewedAt: number;
  dueAt: number;
  curriculumEvidence?: CurriculumEvidence;
};

export function learningReviewKey(parts: readonly string[]): string {
  const value = JSON.stringify(parts);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < value.length; index += 1) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(index))) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

export function normalizeLearningReview(text: string, language: LanguageId): string {
  return text.normalize("NFKC").toLocaleLowerCase(language).replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

export function curriculumCheckId(goalId: string, nativeLanguage: LanguageId, targetLanguage: LanguageId, kind: CurriculumCheckKind): string {
  const pair = `${nativeLanguage}_${targetLanguage}`;
  return learningReviewKey(kind === "transfer" ? ["curriculum", goalId, pair] : ["curriculum-listening", goalId, pair]);
}

const ONE_DAY_MS = 86_400_000;

/** A later independent success in a different context adds durable retention evidence. */
export function recordCurriculumEvidence(previous: CurriculumEvidence | undefined, input: {
  independent: boolean;
  correct: boolean;
  now: number;
  context: string;
}): CurriculumEvidence | undefined {
  if (!input.independent || !input.correct || previous?.confirmedAt !== undefined) return previous;
  if (!previous) return { firstPassedAt: input.now, context: input.context };
  if (input.now - previous.firstPassedAt < ONE_DAY_MS || input.context === previous.context) return previous;
  return { ...previous, confirmedAt: input.now };
}
