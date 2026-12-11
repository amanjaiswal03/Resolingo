import { FinishReason } from "@google/genai";
import { describe, expect, it, vi } from "vitest";
import type { LessonModelClient } from "./gemini.js";
import { checkPieceMeanings, collectPieces, PIECE_CHECK_INSTRUCTION } from "./piece-meanings.js";

const grammar = () => ({
  hook: {
    text: "Wie viel kostet das Buch?", translation: "How much is the book?",
    chunks: [{ text: "das Buch", translation: "the book" }, { text: "kostet das Buch", translation: "is the book" }],
  },
  examples: [{ text: "Er kann sehr gut kochen.", translation: "He can cook very well." }],
});

function checker(text: string | Error): LessonModelClient & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    generateContent: vi.fn(async (request) => {
      expect(request.config.systemInstruction).toBe(PIECE_CHECK_INSTRUCTION);
      prompts.push(String(request.contents));
      if (text instanceof Error) throw text;
      return { text, candidates: [{ finishReason: FinishReason.STOP }] };
    }),
  };
}

describe("piece meaning check", () => {
  it("finds chunks in grammar, conversation and phrase lessons", () => {
    expect(collectPieces(grammar()).map((ref) => ref.piece)).toEqual(["das Buch", "kostet das Buch"]);
    const conversation = { phrases: [{ text: "Ich möchte einen Kaffee.", translation: "I'd like a coffee.", chunks: [{ text: "einen Kaffee", translation: "a coffee" }] }] };
    expect(collectPieces(conversation)[0]).toMatchObject({ piece: "einen Kaffee", sentence: "Ich möchte einen Kaffee.", sentenceMeaning: "I'd like a coffee." });
    const phrase = { chunks: [{ text: "Schuhe kaufen", translation: "buy shoes" }] };
    expect(collectPieces(phrase, { text: "Ich muss Schuhe kaufen.", translation: "I need to buy shoes" })[0])
      .toMatchObject({ sentence: "Ich muss Schuhe kaufen.", sentenceMeaning: "I need to buy shoes" });
  });

  it("replaces a meaning copied from the end of the sentence's translation and drops its gloss", async () => {
    const json = grammar();
    (json.hook.chunks[1] as Record<string, unknown>).gloss = "kostet das Buch means is the book.";
    const model = checker(JSON.stringify({ items: [{ id: 0, meaning: "the book" }, { id: 1, meaning: "the book costs" }] }));
    const fixed = await checkPieceMeanings({ json, generator: model, model: "m", nativeLanguage: "en-US", targetLanguage: "de-DE" });
    expect(fixed).toBe(1);
    expect(json.hook.chunks[1]).toEqual({ text: "kostet das Buch", translation: "the book costs" });
    expect(json.hook.chunks[0]).toEqual({ text: "das Buch", translation: "the book" });
    expect(model.prompts[0]).toContain("kostet das Buch");
    expect(model.prompts[0]).toContain("How much is the book?");
  });

  it("keeps the model's meanings when the check fails or returns nonsense", async () => {
    for (const reply of [new Error("503"), "not json", JSON.stringify({ items: [{ id: 9, meaning: "x" }, { id: 1, meaning: "[[lang:de-DE]]x[[/lang]]" }] })]) {
      const json = grammar();
      expect(await checkPieceMeanings({ json, generator: checker(reply), model: "m", nativeLanguage: "en-US", targetLanguage: "de-DE" })).toBe(0);
      expect(json.hook.chunks[1]?.translation).toBe("is the book");
    }
  });

  it("makes no call when the lesson has no pieces", async () => {
    const model = checker("{}");
    await checkPieceMeanings({ json: { examples: [{ text: "Hallo.", translation: "Hello." }] }, generator: model, model: "m", nativeLanguage: "en-US", targetLanguage: "de-DE" });
    expect(model.prompts).toHaveLength(0);
  });
});
