import type { LanguageCurriculumSource } from "../curriculum-source.js";
import { spanish } from "./es.js";

/** Every language with its own level path besides German, which is defined in german-curriculum.ts. */
export const curriculumSources: readonly LanguageCurriculumSource[] = [
  spanish,
];
