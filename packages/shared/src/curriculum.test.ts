import { describe, expect, it } from "vitest";
import { curriculumSources } from "./curricula/index.js";
import { curriculumAbilities, curriculumGoals, curriculumListening, hasCurriculum, languageCurriculum } from "./curriculum.js";
import { curriculumSlots, listeningSlots } from "./curriculum-source.js";
import { planCurriculumLesson } from "./curriculum-planner.js";
import { curriculumLevels, germanCurriculum } from "./german-curriculum.js";
import { germanListening } from "./german-listening.js";
import { grammarPacing, grammarTopics } from "./grammar.js";
import { languageIds, type LanguageId } from "./languages.js";
import { conversationPacing } from "./pimsleur.js";
import { CreateDailyLessonRequestSchema } from "./schemas.js";
import { segmentWords } from "./segment.js";

const withPath = languageIds.filter((language) => hasCurriculum(language));

describe("level curricula", () => {
  it("uses German's goals as the slot list", () => {
    expect(curriculumLevels.flatMap((level) => germanCurriculum[level].map((goal) => goal.id.slice(3)))).toEqual([...curriculumSlots]);
    expect(Object.keys(germanListening).map((id) => id.slice(3))).toEqual([...listeningSlots]);
  });

  it("registers each language once", () => {
    const prefixes = curriculumSources.map((source) => source.prefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(prefixes).not.toContain("de");
    for (const prefix of prefixes) expect(languageIds.some((id) => id.startsWith(`${prefix}-`)), prefix).toBe(true);
  });

  describe.each(withPath)("%s", (language: LanguageId) => {
    it("pairs every goal with a same-level grammar point of its own language and a short model line", () => {
      const ids = new Set<string>();
      const prefix = language.split("-")[0];
      for (const level of curriculumLevels) {
        const topics = grammarTopics(language, level);
        expect(new Set(topics.map((topic) => topic.id)).size, `${language} ${level} topic ids`).toBe(topics.length);
        for (const topic of topics) expect(topic.id.startsWith(`${prefix}-`), topic.id).toBe(true);
        const goals = curriculumGoals(language, level);
        expect(goals.length).toBe(germanCurriculum[level].length);
        for (const goal of goals) {
          expect(goal.level).toBe(level);
          expect(goal.id.startsWith(`${prefix}-`)).toBe(true);
          expect(ids.has(goal.id)).toBe(false);
          ids.add(goal.id);
          expect(CreateDailyLessonRequestSchema.safeParse({
            type: "conversation", idempotencyKey: "7cb131f0-7c49-44c1-8cfe-18cab8b64eaa", curriculumGoalId: goal.id,
          }).success, goal.id).toBe(true);
          expect(topics.some((topic) => topic.id === goal.ruleId), `${language} ${goal.id} ${goal.ruleId}`).toBe(true);
          expect(goal.model.text.trim()).not.toBe("");
          expect(goal.model.text).not.toBe(goal.transfer.text);
          if (prefix !== "de") expect(goal.scene).not.toMatch(/\bGerman\b/u);
          const limit = Math.min(conversationPacing[level].wordsPerTurn, grammarPacing[level].words);
          expect(segmentWords(goal.model.text, language).length, `${language} ${goal.id}: ${goal.model.text}`).toBeLessThanOrEqual(limit);
          expect(segmentWords(goal.transfer.text, language).length, `${language} ${goal.id}: ${goal.transfer.text}`).toBeLessThanOrEqual(limit);
        }
      }
    });

    it("has two distinct listening texts with distinct options for every listening goal", () => {
      for (const level of curriculumLevels) {
        for (const ability of curriculumAbilities(language, level)) {
          const goals = curriculumGoals(language, level).map((goal) => goal.id);
          for (const goalId of ability.goals) expect(goals, `${language} ${ability.id}`).toContain(goalId);
          if (!ability.checks.includes("listen")) continue;
          expect(ability.goals.some((goalId) => curriculumListening(language, goalId).length === 2), `${language} ${ability.id}`).toBe(true);
        }
      }
      for (const level of curriculumLevels) {
        for (const goal of curriculumGoals(language, level)) {
          const tasks = curriculumListening(language, goal.id);
          if (!tasks.length) continue;
          expect(tasks[0]!.text).not.toBe(tasks[1]!.text);
          for (const task of tasks) {
            expect(task.text.length, `${language} ${goal.id}`).toBeGreaterThanOrEqual(5);
            expect(task.text.length, `${language} ${goal.id}`).toBeLessThanOrEqual(240);
            expect(new Set(task.options.map((option) => option.toLocaleLowerCase())).size).toBe(3);
          }
        }
      }
    });

    it("plans a lesson from the language's own goals", () => {
      const plan = planCurriculumLesson({ language, level: "A1", type: "conversation", lessons: [], signals: {}, seed: "s", now: 0 });
      expect(languageCurriculum(language)!.A1).toContain(plan.goal);
    });
  });

  it("has no path for languages without reviewed lines", () => {
    for (const language of languageIds.filter((id) => !withPath.includes(id))) {
      expect(curriculumGoals(language, "A1")).toEqual([]);
    }
  });
});

describe("curriculum grammar catalogs", () => {
  it.each(curriculumSources.map((source) => [source.prefix, source] as const))("files every %s topic under an area", (_prefix, source) => {
    for (const rows of Object.values(source.grammar)) for (const row of rows) expect(row.area, row.id).toBeDefined();
  });
});
