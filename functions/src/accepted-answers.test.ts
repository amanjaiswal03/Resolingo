import type { LessonSegment } from "@resolingo/shared";
import { describe, expect, it, vi } from "vitest";
import { addAcceptedAnswers, cleanAccepted, recallAnswers, withAcceptedAnswers } from "./accepted-answers.js";
import type { LessonModelClient } from "./gemini.js";

vi.mock("firebase-functions", () => ({ logger: { warn: vi.fn() } }));

const segment = (fields: Partial<LessonSegment> & Pick<LessonSegment, "id" | "speaker" | "language" | "text">): LessonSegment => ({
  kind: "drill",
  delivery: "warm",
  ...fields,
});

const lesson: LessonSegment[] = [
  segment({ id: "cue", speaker: "teacher", language: "en-US", text: "How do you say: I would like a coffee?", pauseAfterMs: 4_000 }),
  segment({ id: "answer", speaker: "teacher", language: "de-DE", text: "Ich möchte einen Kaffee.", translation: "I would like a coffee." }),
  segment({ id: "model", kind: "example", speaker: "speakerA", language: "de-DE", text: "Guten Morgen.", pauseAfterMs: 3_000 }),
  segment({ id: "echo", speaker: "speakerA", language: "de-DE", text: "Guten Morgen." }),
];

function client(text: string): LessonModelClient {
  return { generateContent: vi.fn().mockResolvedValue({ text }) };
}

describe("accepted answers", () => {
  it("asks only about answers recalled from a teaching-language cue", () => {
    expect(recallAnswers(lesson, "de-DE")).toEqual([
      { id: "answer", text: "Ich möchte einen Kaffee.", meaning: "I would like a coffee." },
    ]);
  });

  it("keeps clean, distinct wordings and drops copies, glosses and markup", () => {
    expect(cleanAccepted("Ich möchte einen Kaffee.", [
      "ich möchte einen Kaffee",
      "Ich hätte gern einen Kaffee.",
      "Einen Kaffee, bitte (a coffee please)",
      "[[lang:de-DE]]Kaffee[[/lang]]",
      "Ich hätte gern einen Kaffee",
      "Einen Kaffee, bitte.",
      "Ich nehme einen Kaffee.",
      "Ich will einen Kaffee.",
      42,
    ])).toEqual(["Ich hätte gern einen Kaffee.", "Einen Kaffee, bitte.", "Ich nehme einen Kaffee."]);
    expect(cleanAccepted("Ja.", "nope")).toEqual([]);
  });

  it("stores alternatives on the answer and leaves the lesson alone on failure", async () => {
    const input = { nativeLanguage: "en-US", targetLanguage: "de-DE", level: "A1", model: "m" } as const;
    const added = await addAcceptedAnswers(lesson, input, client(JSON.stringify({
      answers: [{ id: "answer", accepted: ["Ich hätte gern einen Kaffee."] }, { id: "echo", accepted: ["Morgen."] }],
    })));
    expect(added.find(({ id }) => id === "answer")?.accepted).toEqual(["Ich hätte gern einen Kaffee."]);
    expect(added.find(({ id }) => id === "echo")?.accepted).toBeUndefined();
    expect(await addAcceptedAnswers(lesson, input, client("not json"))).toBe(lesson);
    const failing: LessonModelClient = { generateContent: vi.fn().mockRejectedValue(new Error("down")) };
    expect(await addAcceptedAnswers(lesson, input, failing)).toBe(lesson);
  });
});

describe("withAcceptedAnswers", () => {
  it("copies accepted wordings onto rendered segments by id", () => {
    const rendered = [{ id: "a", text: "x", audioPath: "p/a.wav" }, { id: "b", text: "y", audioPath: "p/b.wav" }];
    const merged = withAcceptedAnswers(rendered, [{ id: "b", accepted: ["z"] }, { id: "a" }]);
    expect(merged).toEqual([{ id: "a", text: "x", audioPath: "p/a.wav" }, { id: "b", text: "y", audioPath: "p/b.wav", accepted: ["z"] }]);
  });
});
