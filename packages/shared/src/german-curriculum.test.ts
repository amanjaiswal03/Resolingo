import { describe, expect, it } from "vitest";
import { CreateDailyLessonRequestSchema } from "./schemas.js";
import { curriculumLevels, germanCurriculum, selectGermanGoal } from "./german-curriculum.js";
import { grammarPacing, grammarTopics } from "./grammar.js";
import { conversationPacing } from "./pimsleur.js";
import { segmentWords } from "./segment.js";

describe("German curriculum", () => {
  it("pairs every objective with a same-level grammar point and an independent transfer task", () => {
    const ids = new Set<string>();
    for (const level of curriculumLevels) {
      const topics = grammarTopics("de-DE", level);
      for (const goal of germanCurriculum[level]) {
        expect(goal.level).toBe(level);
        expect(ids.has(goal.id)).toBe(false);
        ids.add(goal.id);
        expect(CreateDailyLessonRequestSchema.safeParse({
          type: "conversation", idempotencyKey: "7cb131f0-7c49-44c1-8cfe-18cab8b64eaa", curriculumGoalId: goal.id,
        }).success).toBe(true);
        expect(topics.some((topic) => topic.id === goal.ruleId), goal.id).toBe(true);
        expect(goal.model.text).not.toBe(goal.transfer.text);
        expect(segmentWords(goal.model.text, "de-DE").length, goal.id)
          .toBeLessThanOrEqual(Math.min(conversationPacing[level].wordsPerTurn, grammarPacing[level].words));
      }
    }
  });

  it("covers unseen goals first, pairs grammar with a recent conversation, and revisits the least recent", () => {
    const [first, second, ...rest] = germanCurriculum.A1;
    expect(selectGermanGoal("A1", [first!.id, ...germanCurriculum.B1.map((goal) => goal.id)]).id).toBe(second!.id);
    expect(selectGermanGoal("A1", [], rest[0]!.id).id).toBe(rest[0]!.id);
    const history = germanCurriculum.A1.map((goal) => goal.id).reverse();
    expect(selectGermanGoal("A1", history).id).toBe(first!.id);
  });
});
