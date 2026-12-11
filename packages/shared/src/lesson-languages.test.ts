import { describe, expect, it } from "vitest";
import { curriculumSources } from "./curricula/index.js";
import { curriculumSlots } from "./curriculum-source.js";
import { grammarPacing, grammarTopics, shapeGrammarLesson } from "./grammar.js";
import { languages, type LanguageId } from "./languages.js";
import { firstTriesFollowModels } from "./lesson-order.js";
import { lessonDisplayText } from "./markup.js";
import { segmentWords } from "./segment.js";
import { conversationPacing, shapePimsleurLesson } from "./pimsleur.js";
import type { LessonSegment } from "./schemas.js";
import { line } from "./teaching.js";

/**
 * The shorter grammar and conversation lessons are built the same way for
 * every language we offer: as the target language, using each language's own
 * curriculum lines, and as the teaching language, where every fixed teacher
 * line comes from that language's table.
 */
const sourceFor = (language: LanguageId) => curriculumSources.find((source) => source.prefix === language.split("-")[0]);

/** Real target-language lines from that language's curriculum: the longest that still fit an A1 turn, one per goal. */
function sentences(language: LanguageId): string[] {
  const source = sourceFor(language);
  if (!source) {
    return ["Ich hätte gern einen Kaffee mit Milch.", "Möchten Sie auch etwas essen?", "Ja, ein Croissant, bitte.",
      "Das macht vier Euro fünfzig.", "Kann ich mit Karte zahlen?", "Wir sehen uns morgen am Bahnhof.",
      "Ich muss heute lange arbeiten.", "Der Zug fährt um acht Uhr."];
  }
  const count = (text: string) => segmentWords(text, language).length;
  return [...new Set(curriculumSlots.map((slot) => source.goals[slot][1]))]
    .filter((text) => count(text) <= conversationPacing.A1.wordsPerTurn)
    .sort((left, right) => count(right) - count(left))
    .slice(0, 8);
}

const built = (segments: LessonSegment[]) => new Set(segments
  .filter((segment, index) => segment.phase === "answer" && segments[index - 1]?.phase === "buildup")
  .map((segment) => segment.text));

function conversation(target: LanguageId, native: LanguageId, level: "A1" | "A2" | "B1" | "B2") {
  const turns = sentences(target).slice(0, 5).map((text, index) => ({
    speaker: index % 2 === 0 ? "speakerB" : "speakerA", text, translation: `line ${index + 1}`, language: target,
  }));
  return shapePimsleurLesson({
    title: "A test conversation", learnerRole: "speakerA",
    speakerNames: { teacher: "Mira", speakerA: "Lukas", speakerB: "Anna" },
    lines: turns,
    phrases: turns.map((turn) => ({ ...turn, note: "A short note." })),
  }, { nativeLanguage: native, targetLanguage: target, level });
}

function grammar(target: LanguageId, native: LanguageId) {
  const [hook, ...rest] = sentences(target);
  const topic = grammarTopics(target, "A2")[0]!;
  const item = (text: string, index: number) => ({ text, answer: text, translation: `example ${index + 1}` });
  return shapeGrammarLesson({
    title: "A test rule", summary: "One rule.", goal: "Use one rule.", speakerNames: { teacher: "Mira" },
    hook: item(hook!, 0), examples: rest.slice(0, 3).map((text, index) => item(text, index + 1)),
    noticeCue: "What changes?", notice: "One thing changes.", rule: "This is the rule.", recap: "Remember the rule.",
    breakdown: [{ explanation: "First step." }, { explanation: "Second step." }],
    drills: rest.map((text, index) => item(text, index + 1)),
    recombinations: [item(rest.at(-1)!, 9)],
    checks: [{ cue: "When?", answer: "Always." }],
    closing: "Use it today.",
  }, { nativeLanguage: native, targetLanguage: target, level: "A2", topic });
}

/** English teaches every target except English itself, which Spanish teaches. */
const teacherFor = (target: LanguageId): LanguageId => (target.startsWith("en") ? "es-ES" : "en-US");

describe("shorter lessons in every language", () => {
  it("covers every language we offer", () => {
    expect(languages).toHaveLength(32);
  });

  for (const { id } of languages) {
    it(`builds the shorter conversation and grammar lessons with ${id} as the target language`, () => {
      for (const level of ["A1", "A2", "B1", "B2"] as const) {
        const segments = conversation(id, teacherFor(id), level)!.segments;
        // Every turn is still practised, only the longest are broken into pieces, and the role-play replaces the replay.
        expect(segments.filter((segment) => segment.phase === "answer")).toHaveLength(5);
        expect(built(segments).size).toBeLessThanOrEqual(conversationPacing[level].buildups);
        expect(segments.some((segment) => segment.phase === "closing" && segment.speaker !== "teacher")).toBe(false);
        expect(segments.find((segment) => segment.phase === "roleplay")?.text).toContain("Lukas");
        expect(firstTriesFollowModels(segments)).toBe(true);
      }
      const lesson = grammar(id, teacherFor(id));
      expect(lesson).not.toBeNull();
      const segments = lesson!.segments;
      const models = segments.filter((segment) => segment.kind === "example" && (segment.phase === "hook" || segment.phase === "example"));
      expect(new Set(models.map((segment) => segment.text)).size).toBe(grammarPacing.A2.examples);
      const ruleAt = segments.findIndex((segment) => segment.phase === "rule");
      const hook = models[0]!.text;
      expect(segments.slice(ruleAt).some((segment) => segment.phase === "answer" && segment.text === hook)).toBe(false);
      expect(segments.at(-2)?.phase).toBe("recap");
      expect(lessonDisplayText(segments.at(-2)!.text)).toBe("Remember the rule.");
      expect(firstTriesFollowModels(segments)).toBe(true);
    });

    it(`teaches in ${id} with the meaning before the note`, () => {
      const target: LanguageId = id.startsWith("de") ? "fr-FR" : "de-DE";
      const segments = conversation(target, id, "A2")!.segments;
      const means = line(id, "thatMeans", { meaning: "line 1" });
      const explained = segments.find((segment) => segment.phase === "breakdown" && segment.speaker === "teacher" && segment.kind === "explanation")!;
      expect(lessonDisplayText(explained.text)).toBe(`${lessonDisplayText(means)} A short note.`);
      expect(grammar(target, id)?.segments.at(-2)?.phase).toBe("recap");
    });
  }
});
