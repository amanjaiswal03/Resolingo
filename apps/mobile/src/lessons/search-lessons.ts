import { visibleLessonText, type Lesson } from "@resolingo/shared";

type SearchableLesson = Pick<Lesson, "title" | "topic" | "summary" | "nativeText" | "translation" | "segments">;

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .toLowerCase()
    .replace(/\p{M}+/gu, "")
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Searches titles and lesson speech in either language, ignoring accents and punctuation. */
export function lessonMatchesSearch(lesson: SearchableLesson, query: string): boolean {
  const needle = normalize(query);
  if (!needle) return true;

  const fields = [
    lesson.title,
    lesson.topic,
    lesson.summary,
    lesson.nativeText,
    lesson.translation,
    ...lesson.segments.flatMap((segment) => [
      segment.text,
      segment.translation,
      segment.transliteration,
      ...(segment.accepted ?? []),
    ]),
  ];

  return fields.some((value) => {
    if (!value) return false;
    const visible = visibleLessonText(value);
    return normalize(visible).includes(needle);
  });
}
