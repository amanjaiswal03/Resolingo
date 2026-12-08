import { describe, expect, it } from "vitest";
import { feedbackSoundForChoice, feedbackSoundForSpoken } from "./feedback-sound";

describe("feedback sounds", () => {
  it("plays correct, close or try again for a spoken answer", () => {
    expect(feedbackSoundForSpoken("matched")).toBe("correct");
    expect(feedbackSoundForSpoken("close")).toBe("close");
    expect(feedbackSoundForSpoken("retry")).toBe("retry");
    expect(feedbackSoundForSpoken("unclear")).toBe("retry");
  });

  it("plays correct or try again for a picked meaning", () => {
    expect(feedbackSoundForChoice(true)).toBe("correct");
    expect(feedbackSoundForChoice(false)).toBe("retry");
  });
});
