import { languageById, type LanguageId } from "./languages.js";
import type { OffScriptLine } from "./on-script.js";
import type { LessonSegment } from "./schemas.js";
import { isEnglish, stopwords, teachingLanguage } from "./teaching.js";

/**
 * The teacher speaks the learner's own language. A model that is prompted in
 * English sometimes slips back into English for a note, a gloss meaning, a
 * translation, or a title, so a Hindi lesson ends up half in English. These
 * checks are deterministic and cost no model call: a non-Latin teaching
 * language is checked by script, and a Latin one by English function words
 * that do not occur in that language.
 */

/** The usual script of each teaching language whose script is not Latin. */
const SCRIPT_NAME: Partial<Record<string, string>> = {
  ar: "Arabic script",
  bn: "Bengali script",
  gu: "Gujarati script",
  hi: "Devanagari",
  ja: "Japanese (kanji and kana)",
  kn: "Kannada script",
  ko: "Hangul",
  ml: "Malayalam script",
  pa: "Gurmukhi",
  ru: "Cyrillic",
  ta: "Tamil script",
  zh: "Traditional Chinese characters",
};

function base(language: LanguageId): string {
  return language.split("-")[0]!.toLowerCase();
}

/** True when the teaching language is not written in Latin script. */
export function nonLatinTeaching(language: LanguageId): boolean {
  return base(language) in SCRIPT_NAME;
}

/**
 * One prompt rule, added to every lesson request for a non-English learner.
 * The rest of the prompt is in English, so the model needs to be told plainly
 * that only the JSON keys stay English.
 */
export function teachingLanguageRule(native: LanguageId, target: LanguageId): string {
  if (isEnglish(native)) return "";
  const label = languageById[native].label;
  const script = SCRIPT_NAME[base(native)];
  const targetLabel = languageById[target].label;
  return [
    `Language rule: the learner's own language is ${label} (${native}), and they may not understand English.`,
    `Write everything the learner hears or reads that is not ${targetLabel} speech in ${label} only${script ? `, in ${script}` : ""}: title, topic, summary, every translation, focusTranslation, meaning and gloss, every note, cue, tip, explanation, rule, check, recap, appIntro, and closing.`,
    `Never write any of those in English, not even one phrase, and never fall back to English for a word that is hard to translate: explain it in ${label} instead.`,
    `Only the JSON keys, names, {placeholders}, and ${targetLabel} words wrapped in [[lang:${target}]]...[[/lang]] tags are not ${label}.${isEnglish(target) ? ` English is the target language here, so every English word inside a ${label} line is a quoted target word and must be wrapped in those tags.` : ""}`,
  ].join(" ");
}

/**
 * English words that are not words in any Latin-script teaching language we
 * support. Short words that are (to, on, do, we, my, at, for, see, will,
 * just, also, so, man) are left out on purpose.
 */
const ENGLISH_MARKERS = new Set([
  "the", "you", "your", "you're", "you'll", "would", "could", "should", "what", "this", "that", "that's",
  "with", "and", "is", "are", "it's", "let's", "here's", "means", "mean", "listen", "repeat", "after", "again",
  "how", "say", "they", "she", "when", "where", "why", "which", "there", "now", "try", "out", "loud", "turn",
  "well", "done", "good", "great", "sentence", "word", "words", "learn", "practice", "today", "before", "about",
  "remember", "know", "can", "of", "not", "just", "said", "one", "more", "together", "polite", "friend",
]);

/** English markers that are also everyday words in one of the Latin teaching languages. */
const MARKER_CLASHES: Partial<Record<string, readonly string[]>> = {
  da: ["and", "just", "mean"],
  nb: ["and", "just"],
  sv: ["and", "just"],
  tr: ["can", "say", "one"],
  de: ["mean"],
  fil: ["can"],
  id: ["can"],
  ms: ["can"],
};

const WORD = /[\p{L}\p{M}][\p{L}\p{M}'’]*/gu;
const LATIN_WORD = /^[\p{Script=Latin}'’]+$/u;

/** Only the teaching-language words: quoted target words and placeholders are left out. */
function teachingWords(text: string, native: LanguageId): string[] {
  const own = text
    .replace(/\[\[lang:([^\]]+)\]\]([\s\S]*?)\[\[\/lang\]\]/gu, (_match, language: string, inner: string) => (
      teachingLanguage(language as LanguageId) === teachingLanguage(native) ? ` ${inner} ` : " "
    ))
    .replace(/\[\[\/?[^\]]*\]\]/gu, " ")
    .replace(/\{[A-Za-z0-9]+\}/gu, " ");
  return own.match(WORD) ?? [];
}

function fold(word: string): string {
  return word.normalize("NFC").replace(/’/gu, "'").toLocaleLowerCase("en-US");
}

/** Words that may appear in the teaching language as they are: names, the app's name, and the lesson's own target words. */
export function allowedForeignWords(values: readonly string[]): Set<string> {
  const allowed = new Set<string>(["resolingo"]);
  for (const value of values) {
    for (const word of value.replace(/\[\[\/?[^\]]*\]\]/gu, " ").match(WORD) ?? []) allowed.add(fold(word));
  }
  return allowed;
}

/**
 * English words in a line that should be fully in the teaching language.
 * Returns the words when the line reads as mixed, and an empty list when it
 * is clean. One stray Latin word, such as a brand, is never enough.
 */
export function wrongLanguageWords(
  text: string | undefined,
  native: LanguageId,
  allowed: ReadonlySet<string> = new Set(),
): string[] {
  if (!text || isEnglish(native)) return [];
  const words = teachingWords(text, native);
  if (words.length === 0) return [];
  if (nonLatinTeaching(native)) {
    const latin = words.filter((word) => LATIN_WORD.test(word) && word.length >= 2 && !allowed.has(fold(word)));
    const latinLetters = latin.join("").length;
    const letters = words.join("").length;
    if (latin.length >= 2 || (latin.length === 1 && latinLetters * 2 >= letters)) return [...new Set(latin)];
    return [];
  }
  const own = stopwords(native);
  const clashes = new Set(MARKER_CLASHES[base(native)] ?? []);
  const english = words.filter((word) => {
    const folded = fold(word);
    return ENGLISH_MARKERS.has(folded) && !clashes.has(folded) && !own?.has(folded) && !allowed.has(folded);
  });
  if (english.length >= 3 || (english.length >= 2 && english.length * 10 >= words.length * 3)) return [...new Set(english)];
  return [];
}

export type WrongLanguageReport = {
  /** Segments whose teaching words, or whose translation, are not in the teaching language. */
  lines: OffScriptLine[];
  /** title, topic, or summary, when one of them is in the wrong language. */
  fields: string[];
};

/**
 * Every place in a lesson where the learner would hear or read English
 * instead of their own language: teacher lines, the translation of each
 * target line, and the title, topic, and summary.
 */
export function wrongLanguageLines(
  lesson: {
    title?: string;
    topic?: string;
    summary?: string;
    segments: readonly LessonSegment[];
    speakerNames?: Partial<Record<string, string>>;
  },
  native: LanguageId,
  target: LanguageId,
  /** Material the lesson is built on, such as the learner's own phrase, which may be written in any language. */
  sources: readonly string[] = [],
): WrongLanguageReport {
  if (isEnglish(native)) return { lines: [], fields: [] };
  const allowed = allowedForeignWords([
    ...Object.values(lesson.speakerNames ?? {}).filter((name): name is string => typeof name === "string"),
    ...lesson.segments.filter((segment) => segment.language === target).map((segment) => segment.text),
    ...sources,
  ]);
  const lines = lesson.segments.flatMap((segment) => {
    const words = segment.language === target
      ? wrongLanguageWords(segment.translation, native, allowed)
      : wrongLanguageWords(segment.text, native, allowed);
    return words.length > 0 ? [{ id: segment.id, kind: segment.kind, words }] : [];
  });
  const fields = (["title", "topic", "summary"] as const).filter((field) => wrongLanguageWords(lesson[field], native, allowed).length > 0);
  return { lines, fields };
}
