import { describe, expect, it } from "vitest";
import { lessonInTargetLanguage, lessonsInTargetLanguage } from "./language-filter";

describe("lessonsInTargetLanguage", () => {
  const german = { id: "de", targetLanguage: "de-DE" as const };
  const spanish = { id: "es", targetLanguage: "es-ES" as const };
  const legacy: { id: string; targetLanguage?: "de-DE" } = { id: "old" };

  it("keeps only the current language and lessons saved before languages were recorded", () => {
    expect(lessonsInTargetLanguage([german, spanish, legacy], "es-ES").map(({ id }) => id)).toEqual(["es", "old"]);
    expect(lessonsInTargetLanguage([german, spanish, legacy], "de-DE").map(({ id }) => id)).toEqual(["de", "old"]);
  });

  it("shows nothing until the learner's language is known", () => {
    expect(lessonInTargetLanguage(german, undefined)).toBe(false);
  });
});
