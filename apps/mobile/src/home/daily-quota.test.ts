import { describe, expect, it } from "vitest";
import { countsTowardCap, dailyCapBlocksStart, lessonsReadyToday } from "./daily-quota";

describe("home daily quota", () => {
  it("blocks another start at the cap", () => {
    expect(dailyCapBlocksStart(3, false)).toBe(true);
    expect(dailyCapBlocksStart(2, false)).toBe(false);
  });

  it("leaves the cap unlocked for unlimited accounts", () => {
    expect(dailyCapBlocksStart(3, true)).toBe(false);
  });

  it("keeps older welcome lessons free", () => {
    expect(countsTowardCap({ plan: { kind: "welcome", date: "2026-11-24" } })).toBe(false);
    expect(countsTowardCap({})).toBe(true);
  });

  it("keeps a deleted lesson in today's count", () => {
    expect(lessonsReadyToday(2, 1, 3)).toBe(3);
    expect(lessonsReadyToday(3, 0, 0)).toBe(3);
    expect(lessonsReadyToday(1, 0, 3)).toBe(3);
  });
});
