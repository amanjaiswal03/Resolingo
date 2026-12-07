import { targetAnswerText } from "./answer-text.js";
import type { LanguageId } from "./languages.js";
import { lessonDisplayText } from "./markup.js";
import type { LessonSegment } from "./schemas.js";
import { needsWordSegment, segmenterAvailable, segmentWords } from "./segment.js";
import { stopwords } from "./teaching.js";

type TranslatedLine = { text: string; translation: string };
const WRITTEN_WORD = String.raw`\p{L}[\p{L}\p{M}]*(?:[’'‐‑-]\p{L}[\p{L}\p{M}]*)*`;
const WORD = new RegExp(`^${WRITTEN_WORD}$`, "u");
const WORD_IN_LINE = new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}])${WRITTEN_WORD}(?![\p{L}\p{M}\p{N}])`, "gu");
const UNSPACED_WORDS = /^(ja|zh)-/u;
const FRAGMENT_PHASES = new Set(["buildup", "chunk", "warmup"]);

/** Strip sentence punctuation while retaining written compounds and contractions. */
export function singleVocabularyWord(text: string, language: LanguageId, verified = false): string | null {
  const word = lessonDisplayText(text).normalize("NFC")
    .replace(/^[\p{Ps}\p{Pi}"'¿¡]+|[\p{Pe}\p{Pf}"'.,!?;:。！？、…]+$/gu, "").trim();
  if (!WORD.test(word)) return null;
  if (UNSPACED_WORDS.test(language) && needsWordSegment(word)) {
    // Hermes lacks dictionary segmentation. It can reuse server-checked words.
    if (!segmenterAvailable() && verified) return word;
    if (segmentWords(word, language).length !== 1) return null;
  }
  return word;
}

/** Translated lines that can back up answers independently of buildup and prior-lesson recall. */
export function reviewModelLines(segments: readonly LessonSegment[], language: LanguageId): (LessonSegment & TranslatedLine)[] {
  return segments.filter((segment): segment is LessonSegment & TranslatedLine =>
    segment.language === language && Boolean(segment.translation?.trim()) && !FRAGMENT_PHASES.has(segment.phase ?? "")
    && (segment.kind === "dialogue" || segment.kind === "example" || segment.kind === "drill"));
}

function textKey(text: string, language: LanguageId): string {
  return lessonDisplayText(text).normalize("NFKC").toLocaleLowerCase(language)
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

export function vocabularyWordInLine(word: string, line: string, language: LanguageId): boolean {
  const text = lessonDisplayText(line).normalize("NFC");
  if (UNSPACED_WORDS.test(language) && needsWordSegment(word)) {
    const key = textKey(word, language);
    if (!segmenterAvailable()) return textKey(text, language) === key;
    return segmentWords(text, language).some((part) => textKey(part, language) === key);
  }
  const spelling = (value: string) => value.toLocaleLowerCase(language).replace(/’/gu, "'").replace(/[‐‑]/gu, "-");
  const key = spelling(word);
  return (text.match(WORD_IN_LINE) ?? []).some((part) => spelling(part) === key);
}

export function reviewAnswersByMeaning(
  lines: readonly TranslatedLine[], targetLanguage: LanguageId, nativeLanguage: LanguageId,
): ReadonlyMap<string, ReadonlySet<string>> {
  const answers = new Map<string, Set<string>>();
  for (const { text, translation } of lines) {
    const key = textKey(translation, nativeLanguage);
    const answer = textKey(targetAnswerText(text, { language: targetLanguage, translation }), targetLanguage);
    if (!key || !answer) continue;
    const matches = answers.get(key) ?? new Set<string>();
    matches.add(answer);
    answers.set(key, matches);
  }
  return answers;
}

/** Identify clipped answers using a fuller model for the same meaning, when there is one. */
export function incompleteReviewAnswer(
  { text, translation }: TranslatedLine,
  targetLanguage: LanguageId,
  nativeLanguage: LanguageId,
  models: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const target = textKey(targetAnswerText(text, { language: targetLanguage, translation }), targetLanguage);
  const meaning = textKey(translation, nativeLanguage);
  // An article can stand on its own for “one, please”, but it cannot name the item in the cue.
  if (targetLanguage === "de-DE" && nativeLanguage.startsWith("en-") && /^(?:a|an|the) .+ please$/u.test(meaning)
    && (/^(?:ein|eine|einen|der|die|das|den) bitte$/u.test(target) || !target.includes(" "))) return true;

  const alternatives = models.get(meaning);
  if (!target || !alternatives) return false;
  const words = segmentWords(target, targetLanguage);
  const functionWords = stopwords(targetLanguage);
  for (const model of alternatives) {
    const longer = segmentWords(model, targetLanguage);
    if (longer.length <= words.length) continue;
    let matched = 0;
    let missingContentWord = false;
    for (const word of longer) {
      const expected = words[matched];
      const inflection = expected && functionWords?.has(expected) && functionWords.has(word)
        && expected.length >= 3 && word.startsWith(expected);
      if (word === expected || inflection) matched += 1;
      else if (!functionWords?.has(word)) missingContentWord = true;
    }
    if (matched === words.length && missingContentWord) return true;
  }
  return false;
}
