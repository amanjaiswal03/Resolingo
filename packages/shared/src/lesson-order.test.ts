import { describe, expect, it } from "vitest";
import { firstTriesFollowModels, firstTryViolations, learnerTurns } from "./lesson-order.js";
import type { LessonSegment } from "./schemas.js";

let id = 0;
function seg(part: Partial<LessonSegment> & Pick<LessonSegment, "text" | "language">): LessonSegment {
  id += 1;
  return { id: `seg_${id}`, speaker: "teacher", kind: "narration", delivery: "warm", ...part } as LessonSegment;
}
const say = (text: string, phase = "example") => seg({ kind: "example", phase, language: "de-DE", text, translation: "I am tired." });
const cue = (text: string, phase = "practice") => seg({ kind: "drill", phase, language: "en-US", text, pauseAfterMs: 6_000 });
const answer = (text: string, phase = "answer") => seg({ kind: "drill", phase, language: "de-DE", text, translation: "I am tired." });
const explain = (text: string) => seg({ kind: "explanation", phase: "rule", language: "en-US", text });

describe("first tries follow a model", () => {
  it("catches a sentence asked for before the teacher says it", () => {
    const lesson = [
      explain("Sein changes with the person."),
      cue("How would you say I am tired?"),
      answer("Ich bin müde."),
    ];
    expect(firstTryViolations(lesson)).toEqual(["Ich bin müde."]);
    expect(firstTriesFollowModels(lesson)).toBe(false);
  });

  it("catches a sentence heard long ago, with other target lines in between", () => {
    const lesson = [
      say("Ich bin müde."),
      say("Du bist müde."),
      explain("Sein changes with the person."),
      cue("How would you say I am tired?"),
      answer("Ich bin müde."),
    ];
    expect(firstTryViolations(lesson)).toEqual(["Ich bin müde."]);
  });

  it("catches a sentence heard only before an earlier learner turn", () => {
    const lesson = [
      say("Ich bin müde."),
      say("Du bist müde."),
      cue("Now you say it: You are tired."),
      answer("Du bist müde."),
      cue("Now you say it: I am tired."),
      answer("Ich bin müde."),
    ];
    expect(firstTryViolations(lesson)).toEqual(["Ich bin müde."]);
  });

  it("accepts a sentence said, explained, then asked, and a later recall from the meaning", () => {
    const lesson = [
      say("Ich bin müde."),
      explain('That means "I am tired".'),
      cue("Now you say it: I am tired."),
      answer("Ich bin müde."),
      say("Du bist müde."),
      cue("Now you say it: You are tired."),
      answer("Du bist müde."),
      cue("How would you say I am tired?", "review"),
      answer("Ich bin müde.", "review"),
    ];
    expect(firstTriesFollowModels(lesson)).toBe(true);
  });

  it("accepts a repeat after the speaker, and lines from earlier lessons", () => {
    const echo = seg({ kind: "example", phase: "breakdown", speaker: "speakerA", language: "de-DE", text: "Danke.", pauseAfterMs: 3_000 });
    const lesson = [
      seg({ kind: "narration", phase: "breakdown", language: "en-US", text: "Repeat after Lukas." }),
      echo,
      seg({ kind: "drill", phase: "answer", speaker: "speakerA", language: "de-DE", text: "Danke." }),
      cue("Do you remember how to say A coffee, please?", "warmup"),
      answer("Einen Kaffee, bitte.", "warmup"),
      cue("Can you say The bill, please?", "roleplay"),
      answer("Die Rechnung, bitte.", "roleplay"),
    ];
    expect(learnerTurns(lesson)).toHaveLength(3);
    expect(firstTryViolations(lesson)).toEqual(["Die Rechnung, bitte."]);
    expect(firstTriesFollowModels(lesson, { learned: ["Die Rechnung, bitte."] })).toBe(true);
  });

  it("ignores questions about the rule", () => {
    const lesson = [
      seg({ kind: "drill", phase: "check", language: "en-US", text: "Which form goes with ich?", pauseAfterMs: 5_000 }),
      seg({ kind: "explanation", phase: "check", language: "de-DE", text: "bin." }),
    ];
    expect(learnerTurns(lesson)).toHaveLength(0);
  });
});
