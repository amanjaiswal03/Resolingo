import { lessonDisplayText } from "./markup.js";
import type { LessonSegment } from "./schemas.js";

/** A spoken line, without markup, case, or punctuation. */
function lineKey(text: string): string {
  return lessonDisplayText(text).normalize("NFC").toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

/** Pauses that ask about the rule, not for a sentence. */
const NOT_A_SENTENCE = new Set(["notice", "check", "listen-check"]);

export type LearnerTurn = {
  /** The segment that ends in the learner's pause: a teaching-language cue, or the model they repeat. */
  prompt: number;
  /** The target line that follows the pause. */
  answer: number;
};

/** Every place the learner is asked to say a target sentence, in lesson order. */
export function learnerTurns(segments: readonly LessonSegment[]): LearnerTurn[] {
  const turns: LearnerTurn[] = [];
  for (let index = 0; index < segments.length - 1; index += 1) {
    const prompt = segments[index]!;
    const answer = segments[index + 1]!;
    if (!prompt.pauseAfterMs || NOT_A_SENTENCE.has(prompt.phase ?? "")) continue;
    if (answer.kind !== "drill" && answer.kind !== "example") continue;
    const cue = prompt.kind === "drill" && prompt.language !== answer.language;
    const echo = prompt.language === answer.language && lineKey(prompt.text) === lineKey(answer.text);
    if (cue || echo) turns.push({ prompt: index, answer: index + 1 });
  }
  return turns;
}

/**
 * The first time a lesson asks the learner to say a sentence, the sentence was
 * just said to them: it is the last target-language line they heard before the
 * pause, played after the previous learner turn (or it is the model they repeat). Only later recalls may ask for it
 * from its meaning alone. Lines from earlier lessons (warm-up reviews, known
 * lines) are already learned and may be recalled straight away.
 */
export function firstTriesFollowModels(
  segments: readonly LessonSegment[],
  options: { learned?: readonly string[] } = {},
): boolean {
  return firstTryViolations(segments, options).length === 0;
}

/** Answers the learner was asked to say before anyone said them. */
export function firstTryViolations(
  segments: readonly LessonSegment[],
  options: { learned?: readonly string[] } = {},
): string[] {
  const asked = new Set((options.learned ?? []).map(lineKey));
  const violations: string[] = [];
  let since = 0;
  for (const turn of learnerTurns(segments)) {
    const prompt = segments[turn.prompt]!;
    const answer = segments[turn.answer]!;
    const key = lineKey(answer.text);
    if (!asked.has(key) && prompt.phase !== "warmup") {
      // The last target-language line before the pause is this sentence, and it came after the previous turn.
      const heard = segments.slice(since, turn.prompt + 1).filter((segment) => segment.language === answer.language).at(-1);
      const modelled = Boolean(heard && lineKey(heard.text) === key);
      if (!modelled) violations.push(lessonDisplayText(answer.text));
    }
    asked.add(key);
    since = turn.answer + 1;
  }
  return violations;
}
