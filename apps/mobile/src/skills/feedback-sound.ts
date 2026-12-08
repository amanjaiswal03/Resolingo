export type FeedbackSound = "correct" | "close" | "retry";
export type SpokenLevel = "matched" | "close" | "retry" | "unclear";

/** The sound for a graded spoken answer. Same three outcomes as the result card's colours. */
export function feedbackSoundForSpoken(level: SpokenLevel): FeedbackSound {
  return level === "matched" ? "correct" : level === "close" ? "close" : "retry";
}

/** The sound for a picked meaning in a recognition question. */
export function feedbackSoundForChoice(right: boolean): FeedbackSound {
  return right ? "correct" : "retry";
}

/** Nudge a sound that has not started after this long, in case iOS just switched the session off. */
export const FEEDBACK_KICK_MS = 300;
/** A feedback sound that has not started by now is dropped. Late sounds confuse more than they help. */
export const FEEDBACK_GIVE_UP_MS = 1_200;
