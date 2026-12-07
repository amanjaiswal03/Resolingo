export const LESSON_REVIEW_LISTENING_FRACTION = 0.5;

/** Use measured audio when available and the saved position as an estimate for older lessons. */
export function lessonListeningFraction(progress: unknown, completed = false): number {
  if (!progress || typeof progress !== "object") return completed ? 1 : 0;
  const { listenedMs, legacyListenedMs, positionMs, durationMs } = progress as Record<string, unknown>;
  const measured = typeof listenedMs === "number" && Number.isFinite(listenedMs) && listenedMs >= 0;
  if (!measured && completed) return 1;
  const legacy = typeof legacyListenedMs === "number" && Number.isFinite(legacyListenedMs) ? Math.max(0, legacyListenedMs) : 0;
  const amount = measured ? listenedMs + legacy : positionMs;
  if (typeof amount !== "number" || !Number.isFinite(amount) || typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0) return 0;
  return Math.min(1, Math.max(0, amount / durationMs));
}
