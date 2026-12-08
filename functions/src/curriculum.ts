import type { Transaction } from "firebase-admin/firestore";
import {
  curriculumCheckId, CurriculumFocusSchema, curriculumGoals, lessonListeningFraction, planCurriculumLesson,
  type CefrLevel, type CurriculumLessonEvidence, type CurriculumLessonType,
  type CurriculumReviewSignal, type GoalSignals, type LanguageId,
} from "@resolingo/shared";
import { db } from "./firebase.js";

const checkKinds = ["listen", "transfer"] as const;

export async function planCurriculum(transaction: Transaction, input: {
  uid: string;
  nativeLanguage: LanguageId;
  targetLanguage: LanguageId;
  level: CefrLevel;
  type: CurriculumLessonType;
  goalId?: string;
  seed: string;
  now: number;
}) {
  const { uid, nativeLanguage, targetLanguage, level } = input;
  const goalIds = curriculumGoals(targetLanguage, level).map((goal) => goal.id);
  const recent = db.collection(`users/${uid}/lessons`).where("curriculumGoalId", "in", goalIds)
    .select("curriculumGoalId", "curriculumFocus", "nativeLanguage", "targetLanguage", "level", "status", "completed", "type", "createdAt", "curriculumSituation");
  const checks = db.collection(`users/${uid}/skillReviews/${nativeLanguage}_${targetLanguage}/items`);
  const reads = goalIds.flatMap((goalId) => checkKinds.map((kind) =>
    ({ goalId, kind, ref: checks.doc(curriculumCheckId(goalId, nativeLanguage, targetLanguage, kind)) })));
  const playback = db.collection(`users/${uid}/lessonProgress`).orderBy("updatedAt", "desc").limit(50);
  const [history, reviews, recentPlayback] = await Promise.all([
    transaction.get(recent),
    transaction.getAll(...reads.map(({ ref }) => ref)),
    transaction.get(playback),
  ]);
  const playbacks = new Map(recentPlayback.docs.map((document) => [document.id, document.data()]));
  const lessons: CurriculumLessonEvidence[] = history.docs.flatMap((document) => {
    const data = document.data();
    if (data.nativeLanguage !== nativeLanguage || data.targetLanguage !== targetLanguage || data.level !== level ||
        data.status !== "ready" || (data.type !== "conversation" && data.type !== "grammar")) return [];
    return [{
      goalId: String(data.curriculumGoalId), type: data.type, completed: data.completed === true,
      listeningFraction: lessonListeningFraction(playbacks.get(document.id), data.completed === true),
      createdAt: typeof data.createdAt?.toMillis === "function" ? data.createdAt.toMillis() : 0,
      variant: CurriculumFocusSchema.safeParse(data.curriculumFocus).data?.variant,
      situation: typeof data.curriculumSituation === "string" && data.curriculumSituation.trim()
        ? data.curriculumSituation.trim().slice(0, 200) : undefined,
    }];
  });
  const signals: GoalSignals = {};
  const byId = new Map(reads.map((read) => [read.ref.id, read]));
  for (const review of reviews) {
    const data = review.data();
    const read = byId.get(review.id);
    if (!read || !data || !Number.isFinite(data.reviewedAt) || !Number.isFinite(data.dueAt) ||
        !["got-it", "almost", "forgot"].includes(data.lastRating)) continue;
    const goal = signals[read.goalId] ??= {};
    goal[read.kind] = data as CurriculumReviewSignal;
  }
  return planCurriculumLesson({ ...input, language: targetLanguage, lessons, signals });
}
