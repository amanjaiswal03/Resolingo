import { describe, expect, it } from "vitest";
import { generationSteps, newlyGraded, parseSpeakAlong, practiceSummary, summaryLine, transcriptSpeakerLabel, turnHeadline } from "./lesson-flow";

it("labels spoken instruction as Narrator and keeps the dialogue speakers' names", () => {
  const names = { teacher: "Mira", speakerA: "Lukas", speakerB: "Anna" };
  expect(transcriptSpeakerLabel("teacher", names)).toBe("Narrator");
  expect(transcriptSpeakerLabel("speakerA", names)).toBe("Lukas");
  expect(transcriptSpeakerLabel("speakerB", names)).toBe("Anna");
});

describe("generationSteps", () => {
  it("marks the current stage active and earlier ones done", () => {
    expect(generationSteps("generating_content").map((step) => step.state)).toEqual(["done", "active", "todo", "todo"]);
    expect(generationSteps("synthesizing_audio").map((step) => step.state)).toEqual(["done", "done", "active", "todo"]);
  });
  it("treats a missing or queued lesson as choosing the topic", () => {
    expect(generationSteps(null)[0]!.state).toBe("active");
    expect(generationSteps("queued")[0]!.state).toBe("active");
  });
  it("finishes every step when ready", () => {
    expect(generationSteps("ready").every((step) => step.state === "done")).toBe(true);
  });
});

describe("newlyGraded", () => {
  it("finds the answer that moved from checking to a verdict", () => {
    expect(newlyGraded({ a: { verdict: "recalled" }, b: { verdict: "checking" } }, { a: { verdict: "recalled" }, b: { verdict: "compare", heard: "hallo" } })).toBe("b");
  });
  it("ignores answers that are still checking or unchanged", () => {
    expect(newlyGraded({ a: { verdict: "recalled" } }, { a: { verdict: "recalled" }, b: { verdict: "checking" } })).toBeNull();
  });
  it("sees a retried answer with a new transcript", () => {
    expect(newlyGraded({ a: { verdict: "compare", heard: "x" } }, { a: { verdict: "compare", heard: "y" } })).toBe("a");
  });
});

describe("practice summary", () => {
  it("counts spoken lines and those worth another try", () => {
    const summary = practiceSummary(6, ["matched", "matched", "close", "retry", "skipped", "unclear"]);
    expect(summary).toEqual({ total: 6, spoken: 4, matched: 2, toPractice: 2, skipped: 1, unclear: 1 });
    expect(summaryLine(summary)).toBe("2 of 4 spoken lines matched. 2 are worth another try.");
  });
  it("praises a clean run", () => {
    expect(summaryLine(practiceSummary(2, ["matched", "matched"]))).toBe("2 of 2 spoken lines matched. Great speaking!");
  });
  it("nudges toward the mic when nothing was spoken", () => {
    expect(summaryLine(practiceSummary(1, []))).toContain("1 speaking turn.");
    expect(summaryLine(practiceSummary(0, []))).toContain("Replay");
  });
});

it("has a headline for every level", () => {
  for (const level of ["matched", "close", "retry", "unclear", "skipped", "checking"] as const) expect(turnHeadline(level)).toBeTruthy();
});

it("only accepts known speak-along choices", () => {
  expect(parseSpeakAlong("on")).toBe("on");
  expect(parseSpeakAlong("off")).toBe("off");
  expect(parseSpeakAlong("maybe")).toBeNull();
  expect(parseSpeakAlong(null)).toBeNull();
});
