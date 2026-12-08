import { describe, expect, it } from "vitest";
import { grammarTopics } from "@resolingo/shared";
import { grammarCoverage, levelMilestones, levelJourney, levelReadiness, milestoneStrengths, strengthBand } from "./level-journey";
import { scheduleReview, type ProgressByCard, type ReviewProgress, type SkillCard, type Skills } from "./model";

const DAY = 86_400_000;
const now = 60 * DAY;
const cards = (prefix: string, count: number): SkillCard[] =>
  Array.from({ length: count }, (_, index) => ({ id: `${prefix}-${index}`, target: `${prefix} ${index}`, meaning: `${prefix} ${index}` }));
const skills = (parts: Partial<{ food: number; accusative: number; modals: number; order: number; people: number }> = {}): Skills => {
  const food = cards("food", parts.food ?? 0);
  const agreement = cards("agreement", parts.accusative ?? 0);
  const modals = cards("modals", parts.modals ?? 0);
  const order = cards("order", parts.order ?? 0);
  const people = cards("people", parts.people ?? 0);
  return {
    wordGroups: [{ id: "food", title: "Food and drink", cards: food }, { id: "people", title: "People and relationships", cards: people }]
      .filter((group) => group.cards.length),
    grammar: [{ id: "agreement", title: "Describe people and things", cards: agreement }, { id: "modals", title: "Talk about wants", cards: modals }]
      .filter((group) => group.cards.length),
    conversations: order.length ? [{ id: "order-food", title: "Order food and drinks", cards: order }] : [],
    phrases: [],
    cards: [...food, ...agreement, ...modals, ...order, ...people],
  };
};

/** A review history that lands on a given strength step: 1 Learning, 2 Familiar, 3 Strong, 4 Mastered. */
function atLevel(step: 1 | 2 | 3 | 4): ReviewProgress {
  const interval = [0, 1, 3, 6, 24][step]!;
  const base = scheduleReview(undefined, { attemptId: "a", now, mode: "recall", rating: step === 1 ? "almost" : "got-it" });
  return { ...base, intervalDays: interval };
}
const all = (skill: Skills, step: 1 | 2 | 3 | 4): ProgressByCard => Object.fromEntries(skill.cards.map((card) => [card.id, atLevel(step)]));

describe("milestone strength", () => {
  it("starts every milestone at Not started", () => {
    const journey = levelJourney("A1", skills(), {});
    expect(journey.milestones.every((item) => item.band === 0 && !item.started)).toBe(true);
    expect(journey.fraction).toBe(0);
    expect(journey.milestones[0]).toMatchObject({ upNext: true, hint: "Grows from lessons on meet people and make small talk" });
    expect(journey.goal).toBe("Bring all 6 to Strong to be ready for A2: everyday errands.");
  });

  it("builds one milestone from words, grammar and conversation across many lessons", () => {
    const skill = skills({ food: 12, accusative: 4, modals: 4, order: 8 });
    const order = milestoneStrengths("A1", skill, all(skill, 3)).find((item) => item.id === "a1-order")!;
    expect(order.parts.map((part) => [part.kind, part.items])).toEqual([["words", 12], ["grammar", 8], ["conversation", 8]]);
    expect(order.strength).toBeCloseTo(0.75);
    expect(order.band).toBe(3);
  });

  it("keeps a few strong items from filling a milestone, so breadth counts", () => {
    const skill = skills({ food: 2, accusative: 1, order: 1 });
    const order = milestoneStrengths("A1", skill, all(skill, 4)).find((item) => item.id === "a1-order")!;
    expect(order.strength).toBeLessThan(0.25);
    expect(order.band).toBe(1);
    expect(order.range[0]).toBeLessThan(order.range[1]);
  });

  it("says which part is missing or weakest", () => {
    const words = skills({ food: 6 });
    expect(milestoneStrengths("A1", words, all(words, 2)).find((item) => item.id === "a1-order")!.hint)
      .toBe("Needs grammar: describe people and things");
    const mixed = skills({ food: 12, accusative: 8, order: 8 });
    const progress = { ...all(mixed, 3), ...Object.fromEntries(mixed.grammar[0]!.cards.map((card) => [card.id, atLevel(1)])) };
    expect(milestoneStrengths("A1", mixed, progress).find((item) => item.id === "a1-order")!.hint)
      .toBe("Strengthen grammar: describe people and things");
  });

  it("shares skills between milestones", () => {
    const skill = skills({ people: 12, accusative: 8 });
    const a1 = milestoneStrengths("A1", skill, all(skill, 2));
    expect(a1.find((item) => item.id === "a1-introduce")!.started).toBe(true);
    expect(a1.find((item) => item.id === "a1-order")!.started).toBe(true);
  });

  it("uses the skill strength steps", () => {
    expect([strengthBand(0, false), strengthBand(0.05, true), strengthBand(0.5, true), strengthBand(0.8, true), strengthBand(1, true)])
      .toEqual([0, 1, 2, 3, 4]);
  });

});

describe("later levels", () => {
  it("ask for more breadth, so the same skills count for less", () => {
    const skill = skills({ people: 12, accusative: 8 });
    const progress = all(skill, 3);
    const a1 = milestoneStrengths("A1", skill, progress).find((item) => item.id === "a1-introduce")!;
    const b1 = milestoneStrengths("B1", skill, progress).find((item) => item.id === "b1-story")!;
    expect(b1.strength).toBeLessThan(a1.strength);
  });
});

describe("moving up", () => {
  const topics = grammarTopics("de-DE", "A1");
  const grammarSkills = (covered: number): Skills => {
    const examples = topics.slice(0, covered).map((topic) => ({ topic, cards: cards(topic.id, 4) }));
    const recipes = levelMilestones.A1;
    const groupOf = (ids: readonly string[]) => [...new Set(ids)].map((id) => ({ id, title: id, cards: cards(id, 40) }));
    const words = groupOf(recipes.flatMap((recipe) => recipe.words));
    const grammar = groupOf(recipes.flatMap((recipe) => recipe.grammar));
    const conversations = groupOf(recipes.flatMap((recipe) => recipe.conversation));
    const taught = examples.flatMap((item) => item.cards);
    grammar[0] = { ...grammar[0]!, cards: [...grammar[0]!.cards, ...taught],
      patterns: examples.map(({ topic, cards: list }) => ({ id: topic.id, title: topic.title, cardIds: list.map((card) => card.id) })) } as typeof grammar[0];
    return { wordGroups: words, grammar, conversations, phrases: [], cards: [...words, ...grammar, ...conversations].flatMap((group) => group.cards) };
  };
  const passedChecks = { demonstrated: 6, total: 6, retained: true, ready: true };

  it("covers every grammar topic in the level syllabus", () => {
    const skill = grammarSkills(3);
    const coverage = grammarCoverage("A1", "de-DE", skill, all(skill, 3));
    expect(coverage).toHaveLength(topics.length);
    expect(coverage.filter((topic) => topic.band >= 3)).toHaveLength(3);
    expect(coverage[5]).toMatchObject({ examples: 0, band: 0 });
  });

  it("waits for every grammar topic, every ability and the official checks", () => {
    const partial = grammarSkills(topics.length - 1);
    const journey = (skill: Skills, step: 1 | 2 | 3 | 4) => levelJourney("A1", skill, all(skill, step));
    const readiness = (skill: Skills, step: 1 | 2 | 3 | 4, official: typeof passedChecks | null) =>
      levelReadiness(journey(skill, step), grammarCoverage("A1", "de-DE", skill, all(skill, step)), official);
    expect(readiness(partial, 4, passedChecks).ready).toBe(false);
    const full = grammarSkills(topics.length);
    expect(readiness(full, 2, passedChecks).ready).toBe(false);
    expect(readiness(full, 4, { ...passedChecks, demonstrated: 5 }).ready).toBe(false);
    expect(readiness(full, 4, { ...passedChecks, retained: false }).ready).toBe(false);
    expect(readiness(full, 4, null).ready).toBe(false);
    expect(readiness(full, 4, passedChecks).ready).toBe(true);
  });

  it("reports how far each step to the next level has come", () => {
    const skill = grammarSkills(3);
    const result = levelReadiness(levelJourney("A1", skill, all(skill, 4)), grammarCoverage("A1", "de-DE", skill, all(skill, 4)),
      { ...passedChecks, demonstrated: 3, retained: false });
    const step = (id: string) => result.requirements.find((item) => item.id === id)!;
    expect(step("grammar")).toMatchObject({ short: "Every grammar topic Strong", done: false, fraction: 3 / topics.length });
    expect(step("checks")).toMatchObject({ detail: "3 of 6", fraction: 0.5 });
    expect(step("retained")).toMatchObject({ short: "Remembered on a later day", fraction: 0 });
  });
});
