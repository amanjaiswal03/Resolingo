import { describe, expect, it } from "vitest";
import { languageIds } from "./languages.js";
import type { LessonSegment } from "./schemas.js";
import { line, TEACHING_KEYS } from "./teaching.js";
import { teachingLanguageRule, wrongLanguageLines, wrongLanguageWords } from "./teaching-language.js";

describe("teaching lines stay in the learner's own language", () => {
  it("finds English in a Hindi teacher line", () => {
    expect(wrongLanguageWords("Now you say it.", "hi-IN")).toEqual(["Now", "you", "say", "it"]);
    expect(wrongLanguageWords("[[lang:de-DE]]Kaffee[[/lang]] means coffee.", "hi-IN")).toEqual(["means", "coffee"]);
    expect(wrongLanguageWords("अब listen करो और repeat करो।", "hi-IN")).toEqual(["listen", "repeat"]);
    expect(wrongLanguageWords("Hello", "hi-IN")).toEqual(["Hello"]);
  });

  it("leaves a clean Hindi line alone, with its quoted target words and names", () => {
    const allowed = new Set(["anna"]);
    expect(wrongLanguageWords("[[lang:de-DE]]Guten Tag[[/lang]] का मतलब है नमस्ते। Anna के बाद दोहराइए।", "hi-IN", allowed)).toEqual([]);
    expect(wrongLanguageWords("Resolingo में आपका स्वागत है, {learner}।", "hi-IN")).toEqual([]);
    expect(wrongLanguageWords("[[lang:hi-IN]]चाय[[/lang]] के लिए [[lang:en-US]]tea[[/lang]] कहते हैं।", "hi-IN")).toEqual([]);
  });

  it("finds English in a Latin-script teaching language", () => {
    expect(wrongLanguageWords("Now listen to the conversation again.", "de-DE")).not.toEqual([]);
    expect(wrongLanguageWords("[[lang:it-IT]]Un caffè[[/lang]] means a coffee, and you say it like this.", "es-ES")).not.toEqual([]);
    expect(wrongLanguageWords("Hör dir das Gespräch noch einmal an.", "de-DE")).toEqual([]);
    expect(wrongLanguageWords("Escucha y repite después de Ana.", "es-ES")).toEqual([]);
    expect(wrongLanguageWords("Jeg vil have en kop kaffe, og så går vi.", "da-DK")).toEqual([]);
  });

  it("never checks an English learner", () => {
    expect(wrongLanguageWords("Now you say it.", "en-US")).toEqual([]);
    expect(teachingLanguageRule("en-GB", "de-DE")).toBe("");
  });

  it("passes every checked-in teaching line in every language", () => {
    const vars = { translation: "", meaning: "", target: "", from: "", to: "", source: "", gap: "", name: "", answer: "", word: "", text: "", topic: "", register: "", language: "" };
    const flagged: string[] = [];
    for (const id of languageIds) {
      for (const key of TEACHING_KEYS) {
        const text = line(id, key, vars);
        if (wrongLanguageWords(text, id).length > 0) flagged.push(`${id}:${key}: ${text}`);
      }
    }
    expect(flagged).toEqual([]);
  });

  it("asks the model for the learner's language and script", () => {
    const rule = teachingLanguageRule("hi-IN", "de-DE");
    expect(rule).toContain("Hindi");
    expect(rule).toContain("Devanagari");
    expect(rule).toContain("[[lang:de-DE]]");
    expect(teachingLanguageRule("hi-IN", "en-US")).toContain("must be wrapped in those tags");
  });
});

describe("wrong-language lines in a lesson", () => {
  const segment = (id: string, kind: LessonSegment["kind"], language: LessonSegment["language"], text: string, translation?: string): LessonSegment => ({
    id, kind, speaker: language === "hi-IN" ? "teacher" : "speakerA", delivery: "warm", language, text, ...(translation ? { translation } : {}),
  });

  it("flags teacher lines, translations, and titles in English", () => {
    const report = wrongLanguageLines({
      title: "Ordering a coffee at the café",
      topic: "कैफ़े में कॉफ़ी मँगाना",
      summary: "आप कॉफ़ी मँगाना सीखेंगे।",
      speakerNames: { teacher: "Mira", speakerA: "Leo", speakerB: "Anna" },
      segments: [
        segment("s1", "narration", "hi-IN", "आज आप कैफ़े में कॉफ़ी मँगाएँगे।"),
        segment("s2", "dialogue", "de-DE", "Einen Kaffee, bitte.", "One coffee, please."),
        segment("s3", "explanation", "hi-IN", "This is the polite way to ask."),
        segment("s4", "drill", "hi-IN", "Leo के बाद दोहराइए।"),
        segment("s5", "dialogue", "de-DE", "Danke schön.", "बहुत धन्यवाद।"),
      ],
    }, "hi-IN", "de-DE");
    expect(report.fields).toEqual(["title"]);
    expect(report.lines.map((issue) => issue.id)).toEqual(["s2", "s3"]);
  });
});
