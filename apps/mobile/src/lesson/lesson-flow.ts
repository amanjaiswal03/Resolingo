import { speakerLabel, type LessonSegment, type LessonStatus, type SpeakerNames } from "@resolingo/shared";
import type { PhraseMatch, VoiceResult } from "./phrase-match";

export type StepState = "done" | "active" | "todo";
export type GenerationStep = { label: string; state: StepState };

export function isPreparingLesson(status: LessonStatus): boolean {
  return status === "queued" || status === "generating_content" || status === "synthesizing_audio";
}

export function transcriptSpeakerLabel(speaker: LessonSegment["speaker"], names: SpeakerNames): string {
  return speaker === "teacher" ? "Narrator" : speakerLabel(speaker, names);
}

/**
 * The stages a new lesson passes through, as a short checklist the learner can
 * follow while it is written. "queued" counts as choosing the topic.
 */
export function generationSteps(status: LessonStatus | null): GenerationStep[] {
  const labels = ["Choosing a fresh topic", "Writing your script", "Recording the voices", "Ready to play"] as const;
  const reached = status === "ready" ? 3
    : status === "synthesizing_audio" ? 2
    : status === "generating_content" ? 1
    : 0;
  return labels.map((label, index) => ({
    label,
    state: index < reached || status === "ready" ? "done" : index === reached ? "active" : "todo",
  }));
}

export type TurnLevel = PhraseMatch["level"];

/** A short, friendly line for the learner right after they speak. */
export function turnHeadline(level: TurnLevel): string {
  switch (level) {
    case "matched": return "Nice, that’s it!";
    case "close": return "Close! Listen and try once more.";
    case "retry": return "Not quite. Listen to the model.";
    case "unclear": return "We couldn’t hear that clearly.";
    case "skipped": return "Skipped. Listen to the model.";
    case "checking": return "Checking…";
  }
}

/** The answer that just got a final verdict, comparing the results before and after an update. */
export function newlyGraded(before: Record<string, VoiceResult>, after: Record<string, VoiceResult>): string | null {
  let latest: string | null = null;
  for (const [id, result] of Object.entries(after)) {
    if (result.verdict === "checking") continue;
    const previous = before[id];
    if (!previous || previous.verdict === "checking" || previous.verdict !== result.verdict || previous.heard !== result.heard) latest = id;
  }
  return latest;
}

export type PracticeSummary = {
  /** Speaking prompts in the lesson. */
  total: number;
  /** Prompts the learner spoke and got graded (matched, close or retry). */
  spoken: number;
  matched: number;
  toPractice: number;
  skipped: number;
  unclear: number;
};

export function practiceSummary(total: number, levels: readonly TurnLevel[]): PracticeSummary {
  const count = (wanted: readonly TurnLevel[]) => levels.filter((level) => wanted.includes(level)).length;
  const matched = count(["matched"]);
  const toPractice = count(["close", "retry"]);
  return { total, spoken: matched + toPractice, matched, toPractice, skipped: count(["skipped"]), unclear: count(["unclear"]) };
}

/** One sentence for the end-of-lesson card. */
export function summaryLine(summary: PracticeSummary): string {
  if (summary.spoken === 0) {
    return summary.total > 0
      ? `This lesson had ${summary.total} speaking ${summary.total === 1 ? "turn" : "turns"}. Turn on the mic next time to get feedback.`
      : "Nicely done. Replay it any time to lock it in.";
  }
  const lines = `${summary.matched} of ${summary.spoken} spoken ${summary.spoken === 1 ? "line" : "lines"} matched`;
  if (summary.toPractice === 0) return `${lines}. Great speaking!`;
  return `${lines}. ${summary.toPractice} ${summary.toPractice === 1 ? "is" : "are"} worth another try.`;
}

/** The learner's answer to "Speak along in this lesson?", remembered on this device. */
export type SpeakAlongChoice = "on" | "off";

export function parseSpeakAlong(raw: string | null): SpeakAlongChoice | null {
  return raw === "on" || raw === "off" ? raw : null;
}
