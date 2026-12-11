import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onTaskDispatched } from "firebase-functions/v2/tasks";
import { EXPO_ACCESS_TOKEN, REGION } from "./config.js";
import { processLessonJob } from "./jobs.js";
import { recordLessonReviews } from "./reviews.js";

export {
  createDailyLesson,
  createPhraseLesson,
  deleteAccount,
  deleteLesson,
  initializeProfile,
  registerPushDevice,
  retryFailedLesson,
  setTelemetryConsent,
  translatePhrase,
  updateReminder,
} from "./callables.js";
export { cleanupAbandonedJobs, dispatchReminders, processPushReceipts, recoverUnenqueuedLessons } from "./schedules.js";
export { createUserProfile } from "./accounts.js";
export { lessonVoiceFeedback } from "./voice-feedback.js";
export { getLessonOfTheDay } from "./lesson-of-the-day.js";

export const generateLessonTask = onTaskDispatched({
  region: REGION,
  secrets: [EXPO_ACCESS_TOKEN],
  retryConfig: { maxAttempts: 3, minBackoffSeconds: 10, maxBackoffSeconds: 120 },
  // 16 lessons at once, each rendering TTS_CONCURRENCY clips. Gemini TTS on Vertex runs on
  // dynamic shared quota (no per-project cap), so watch gemini_tts_fallback 429s before going higher.
  rateLimits: { maxConcurrentDispatches: 16, maxDispatchesPerSecond: 4 },
  memory: "1GiB",
  timeoutSeconds: 900,
}, async (request) => {
  await processLessonJob(request.data as { uid: string; lessonId: string }, request.retryCount ?? 0);
});

/** When the learner finishes a lesson, remember the phrases they produced. */
export const recordLessonReviewItems = onDocumentUpdated({
  document: "users/{uid}/lessons/{lessonId}",
  region: REGION,
}, async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (before?.completed === true || after?.completed !== true || after.reviewsRecorded === true) return;
  const uid = event.params.uid;
  const lessonId = event.params.lessonId;
  if (!uid || !lessonId) return;
  await recordLessonReviews(uid, lessonId);
});
