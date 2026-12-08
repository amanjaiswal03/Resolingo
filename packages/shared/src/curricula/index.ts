import type { LanguageCurriculumSource } from "../curriculum-source.js";
import { english } from "./en.js";
import { spanish } from "./es.js";
import { french } from "./fr.js";
import { italian } from "./it.js";
import { japanese } from "./ja.js";
import { korean } from "./ko.js";
import { polish } from "./pl.js";
import { portuguese } from "./pt.js";
import { russian } from "./ru.js";
import { turkish } from "./tr.js";
import { mandarin } from "./zh.js";

/** Every language with its own level path besides German, which is defined in german-curriculum.ts. */
export const curriculumSources: readonly LanguageCurriculumSource[] = [
  spanish,
  french,
  italian,
  portuguese,
  english,
  japanese,
  korean,
  mandarin,
  russian,
  polish,
  turkish,
];
