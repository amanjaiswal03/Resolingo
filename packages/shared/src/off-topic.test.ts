import { describe, expect, it } from "vitest";
import { offTopicLines, offTopicPhrases } from "./off-topic.js";
import { withoutOffScriptLines } from "./on-script.js";
import type { LessonSegment } from "./schemas.js";

describe("off-topic phrases in an audio lesson", () => {
  it("finds talk of a video, picture, page, or clicking in the teacher's words", () => {
    expect(offTopicPhrases("Listen to how Mia answers in the video.", "en-US")).toEqual(["in the video"]);
    expect(offTopicPhrases("Look at the word on the screen.", "en-US")).toEqual(["on the screen"]);
    expect(offTopicPhrases("As we saw in chapter 3, the verb comes second.", "en-US")).toEqual(["chapter 3"]);
    expect(offTopicPhrases("Click next to continue.", "en-US")).toEqual(["Click next"]);
    expect(offTopicPhrases("Write it down so you remember.", "en-US")).toEqual(["Write it down"]);
    expect(offTopicPhrases("Hör genau hin, wie Mia im Video antwortet.", "de-DE")).toEqual(["im Video"]);
    expect(offTopicPhrases("Écoutez la réponse dans la vidéo.", "fr-FR")).toEqual(["dans la vidéo"]);
    expect(offTopicPhrases("Escucha la respuesta en el vídeo.", "es-ES")).toEqual(["en el vídeo"]);
  });

  it("leaves ordinary lesson talk alone", () => {
    for (const text of [
      "Today you'll ask a neighbour to lend you something.",
      "Each lesson is about five to eight minutes of audio, so it works with the screen off.",
      "You already know this one from an earlier lesson.",
      "Here is the whole conversation again.",
      "We'd like a table at the window.",
    ]) expect(offTopicPhrases(text, "en-US"), text).toEqual([]);
  });

  it("allows a phrase the lesson's own topic is about", () => {
    expect(offTopicPhrases("Can you see me in the video?", "en-US", ["A video call with a colleague"])).toEqual([]);
    expect(offTopicPhrases("Listen again to the clip in the video.", "en-US", ["Ordering coffee"])).not.toEqual([]);
  });

  it("ignores quoted target words", () => {
    expect(offTopicPhrases("[[lang:en-GB]]in the video[[/lang]] is how you say it.", "de-DE")).toEqual([]);
  });
});

describe("off-topic lines in a lesson", () => {
  const base = { speaker: "teacher" as const, delivery: "warm" as const, language: "en-US" as const };
  const segments: LessonSegment[] = [
    { ...base, id: "seg_01", kind: "narration", text: "Today you'll borrow a drill." },
    { ...base, id: "seg_02", kind: "explanation", text: "Notice how Mia answers in the video." },
    { id: "seg_03", kind: "dialogue", speaker: "speakerB", delivery: "warm", language: "de-DE", text: "Natürlich.", translation: "Of course." },
    { ...base, id: "seg_04", kind: "narration", text: "What does Mia offer in the clip?", phase: "listen-check", pauseAfterMs: 3500 },
    { ...base, id: "seg_05", kind: "explanation", text: "Her drill.", phase: "listen-check" },
  ];

  it("drops a teacher note, with the answer of a dropped listening check", () => {
    const issues = offTopicLines(segments, "en-US");
    expect(issues.map((issue) => issue.id)).toEqual(["seg_02", "seg_04"]);
    expect(withoutOffScriptLines(segments, issues)?.map((segment) => segment.id)).toEqual(["seg_01", "seg_03"]);
  });

  it("catches a made-up dialogue line by its translation and asks for a new lesson", () => {
    const line: LessonSegment = { ...segments[2]!, translation: "Of course, as in the video." };
    const issues = offTopicLines([segments[0]!, line], "en-US");
    expect(issues.map((issue) => issue.id)).toEqual(["seg_03"]);
    expect(withoutOffScriptLines([segments[0]!, line], issues)).toBeNull();
  });

  it("does not hold a photo or a page against a dialogue line", () => {
    const line: LessonSegment = { ...segments[2]!, translation: "Is that you in the photo?" };
    expect(offTopicLines([line], "en-US")).toEqual([]);
  });
});
