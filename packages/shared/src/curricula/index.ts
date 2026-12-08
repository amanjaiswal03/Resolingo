import type { LanguageCurriculumSource } from "../curriculum-source.js";
import { arabic } from "./ar.js";
import { bengali } from "./bn.js";
import { danish } from "./da.js";
import { english } from "./en.js";
import { spanish } from "./es.js";
import { filipino } from "./fil.js";
import { french } from "./fr.js";
import { gujarati } from "./gu.js";
import { hindi } from "./hi.js";
import { indonesian } from "./id.js";
import { italian } from "./it.js";
import { japanese } from "./ja.js";
import { kannada } from "./kn.js";
import { korean } from "./ko.js";
import { malayalam } from "./ml.js";
import { malay } from "./ms.js";
import { norwegian } from "./nb.js";
import { punjabi } from "./pa.js";
import { polish } from "./pl.js";
import { portuguese } from "./pt.js";
import { russian } from "./ru.js";
import { swedish } from "./sv.js";
import { tamil } from "./ta.js";
import { turkish } from "./tr.js";
import { vietnamese } from "./vi.js";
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
  norwegian,
  swedish,
  danish,
  indonesian,
  malay,
  vietnamese,
  filipino,
  hindi,
  arabic,
  bengali,
  tamil,
  gujarati,
  kannada,
  malayalam,
  punjabi,
];
