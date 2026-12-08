import type { Lesson, UserProfile } from "@resolingo/shared";

/**
 * Whether a lesson belongs to the language the learner is studying now.
 * Lessons stay stored for every language, so switching back shows them again.
 * Older lessons saved without a language are kept, since they predate switching.
 */
export function lessonInTargetLanguage(lesson: Pick<Lesson, "targetLanguage">, targetLanguage: UserProfile["targetLanguage"] | undefined): boolean {
  if (!targetLanguage) return false;
  return !lesson.targetLanguage || lesson.targetLanguage === targetLanguage;
}

export function lessonsInTargetLanguage<T extends Pick<Lesson, "targetLanguage">>(lessons: readonly T[], targetLanguage: UserProfile["targetLanguage"] | undefined): T[] {
  return lessons.filter((lesson) => lessonInTargetLanguage(lesson, targetLanguage));
}
