import type { LanguageId } from "./languages.js";
import type { LessonSegment } from "./schemas.js";
import type { OffScriptLine } from "./on-script.js";

/**
 * Lessons are audio only. A model trained on video and textbook lessons
 * sometimes slips in a line about something the learner does not have:
 * "... in the video", "look at the picture", "click next", "see chapter 3".
 * These phrases are never part of a spoken lesson, so a line that has one is
 * off topic. The check runs on the teacher's words and on the translation of
 * every target-language line, so a made-up target sentence is caught by its
 * meaning too.
 *
 * A word the lesson is really about is allowed: a lesson set on a video call
 * may say "Can you see me in the video?".
 */

type Pattern = { regex: RegExp; key: string; teacherOnly: boolean };

/**
 * Strong nouns (video, clip, subtitles) never belong in a spoken lesson unless
 * the topic is about them, so they are checked everywhere. Weaker ones
 * (picture, screen, page) are fine in a dialogue about a photo or a cinema,
 * so they are only checked in the teacher's own words.
 */
const all = (source: string, key = "$1"): Pattern => ({ regex: new RegExp(source, "iu"), key, teacherOnly: false });
const teacher = (source: string, key = "$1"): Pattern => ({ regex: new RegExp(source, "iu"), key, teacherOnly: true });

const EN_STRONG = "videos?|clips?|podcasts?|episodes?|subtitles|captions|transcript|worksheets?|textbooks?|workbooks?|slides?";
const EN_WEAK = "pictures?|images?|photos?|screen|page|chart|diagram|book|exercise|chapter|unit|module|lesson\\s+plan";
const EN_DET = "the|this|that|our|today's|the following|the next|the last|the previous";

const PATTERNS: Record<string, Pattern[]> = {
  en: [
    all(`\\b(?:in|on|from|watch|see|pause|replay|rewind|throughout)\\s+(?:${EN_DET})\\s+(${EN_STRONG})\\b`),
    all("\\b(?:this|our|next|previous|today's)\\s+(video|podcast|episode)\\b"),
    all("\\b(subtitles|captions)\\b"),
    all("\\b(?:like\\s+and\\s+)?(subscribe)\\s+(?:to\\s+(?:the|my|our)\\s+channel|for\\s+more)\\b"),
    all("\\b(?:see|shown|listed|written|mentioned)\\s+(above|below)\\b"),
    teacher(`\\b(?:in|on|from|see)\\s+(?:${EN_DET})\\s+(${EN_WEAK})\\b`),
    teacher("\\b(?:this|the|our|next|previous|last|today's)\\s+(chapter|unit|module|worksheet|textbook)\\b"),
    teacher("\\b(click|tap|scroll|swipe)\\s+(?:on|the|here|below|next|down|up)\\b"),
    teacher("\\b(?:write|jot|note)\\s+(?:it|this|that|them|these)\\s+(down)\\b", "write down"),
    teacher("\\b(?:take|make)\\s+(notes)\\b"),
    teacher("\\b(chapter|unit|module|exercise|page)\\s+\\d+\\b"),
  ],
  de: [
    all("\\b(?:im|in\\s+diesem|in\\s+dem)\\s+(Video|Clip|Podcast)\\b"),
    all("\\b(Untertitel)\\b"),
    teacher("\\b(?:im|in\\s+diesem|in\\s+dem|auf\\s+dem|auf\\s+diesem)\\s+(Bild|Foto|Text|Buch|Lehrbuch|Arbeitsblatt|Bildschirm|Kapitel)\\b"),
    teacher("\\b(?:auf\\s+der|in\\s+der)\\s+(Seite|Folie|Tabelle|Abbildung|Übung)\\b"),
    teacher("\\b(klick(?:e|en|t)?)\\b"),
    teacher("\\b(?:siehe|wie)\\s+(oben|unten)\\b"),
  ],
  fr: [
    all("\\b(?:dans|sur)\\s+(?:la|cette)\\s+(vidéo)\\b"),
    all("\\b(sous-titres?)\\b"),
    teacher("\\b(?:dans|sur)\\s+(?:la|cette|le|ce|cet|l')\\s*(image|photo|écran|page|texte|livre|manuel|diapositive|chapitre)\\b"),
    teacher("\\b(cliquez?)\\b"),
    teacher("\\b(?:voir|ci-)\\s*(dessus|dessous)\\b"),
  ],
  es: [
    all("\\b(?:en|del)\\s+(?:el|este|ese)\\s+(vídeo|video)\\b"),
    all("\\b(subtítulos?)\\b"),
    teacher("\\b(?:en|del)\\s+(?:el|este|la|esta|ese|esa)\\s+(imagen|foto|pantalla|página|texto|libro|diapositiva|capítulo)\\b"),
    teacher("\\b(haz\\s+clic|pulsa)\\b"),
  ],
  it: [
    all("\\b(?:nel|in\\s+questo)\\s+(video)\\b"),
    all("\\b(sottotitoli)\\b"),
    teacher("\\b(?:nella|in\\s+questa|sullo|sulla)\\s+(immagine|foto|schermo|pagina|diapositiva)\\b"),
    teacher("\\b(clicca)\\b"),
  ],
  pt: [
    all("\\b(?:no|neste|nesse)\\s+(vídeo|video)\\b"),
    all("\\b(legendas)\\b"),
    teacher("\\b(?:na|nesta|nessa)\\s+(imagem|foto|tela|página|tabela)\\b"),
    teacher("\\b(clique)\\b"),
  ],
  nl: [
    all("\\b(?:in\\s+de|in\\s+deze)\\s+(video)\\b"),
    all("\\b(ondertiteling)\\b"),
    teacher("\\b(?:op\\s+het|in\\s+het|op\\s+de)\\s+(afbeelding|foto|scherm|pagina|tekst|boek|dia)\\b"),
    teacher("\\b(klik)\\b"),
  ],
};

function base(language: LanguageId | string): string {
  return language.split("-")[0]!.toLowerCase();
}

/** True when this teaching language has phrase patterns to check. */
export function checksOffTopicPhrases(language: LanguageId | string): boolean {
  return base(language) in PATTERNS;
}

function plain(value: string): string {
  return value.replace(/\[\[\/?lang(?::[^\]]+)?\]\]/gu, " ").replace(/\s+/gu, " ").trim();
}

/**
 * Phrases about video, pictures, pages, clicking, or a textbook that a spoken
 * lesson never has. A phrase is allowed when its key word is in the lesson's
 * own topic ("a video call", "booking on a website page").
 */
export function offTopicPhrases(
  text: string | undefined,
  language: LanguageId | string,
  topic: readonly string[] = [],
  /** A translation of a dialogue line is checked only for the strong phrases. */
  spokenByTeacher = true,
): string[] {
  if (!text) return [];
  const patterns = PATTERNS[base(language)];
  if (!patterns) return [];
  // Only the teaching-language words are checked; a quoted target word is never a phrase about the lesson.
  const value = plain(text.replace(/\[\[lang:[^\]]+\]\][\s\S]*?\[\[\/lang\]\]/gu, " "));
  const context = topic.join(" ").toLocaleLowerCase();
  const found: string[] = [];
  for (const { regex, key, teacherOnly } of patterns) {
    if (teacherOnly && !spokenByTeacher) continue;
    const match = value.match(regex);
    if (!match) continue;
    const word = (key.startsWith("$") ? match[Number(key.slice(1))] ?? "" : key).toLocaleLowerCase();
    const stem = word.replace(/s$/u, "");
    if (stem.length >= 3 && context.includes(stem)) continue;
    found.push(match[0].trim());
  }
  return found;
}

/**
 * Lines that talk about a video, page, or picture. A teacher line is checked
 * as written. A target-language line is checked through its translation, since
 * that is the meaning the learner would be practising.
 */
export function offTopicLines(
  segments: readonly LessonSegment[],
  nativeLanguage: LanguageId,
  topic: readonly string[] = [],
): OffScriptLine[] {
  return segments.flatMap((segment) => {
    const phrases = segment.language === nativeLanguage
      ? offTopicPhrases(segment.text, nativeLanguage, topic)
      : offTopicPhrases(segment.translation, nativeLanguage, topic, false);
    return phrases.length > 0 ? [{ id: segment.id, kind: segment.kind, words: phrases }] : [];
  });
}
