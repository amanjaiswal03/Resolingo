import { describe, expect, it } from "vitest";
import { mapConcurrent, sharedInFlight, throttledProgress, ttsConcurrency } from "./concurrency.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("mapConcurrent", () => {
  it("keeps order and never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const result = await mapConcurrent([5, 1, 4, 2, 3, 0], 3, async (value) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, value));
      running -= 1;
      return value * 10;
    });
    expect(result).toEqual([50, 10, 40, 20, 30, 0]);
    expect(peak).toBe(3);
  });

  it("handles an empty list", async () => {
    expect(await mapConcurrent([], 4, async () => 1)).toEqual([]);
  });
});

describe("sharedInFlight", () => {
  it("runs one call for the same key while it is in flight, then forgets it", async () => {
    const share = sharedInFlight<number>();
    let calls = 0;
    const gate = deferred<number>();
    const first = share("a", () => { calls += 1; return gate.promise; });
    const second = share("a", () => { calls += 1; return Promise.resolve(2); });
    const other = share("b", async () => { calls += 1; return 3; });
    gate.resolve(1);
    expect(await Promise.all([first, second, other])).toEqual([1, 1, 3]);
    expect(calls).toBe(2);
    expect(await share("a", async () => { calls += 1; return 4; })).toBe(4);
    expect(calls).toBe(3);
  });

  it("does not keep a failure for later calls", async () => {
    const share = sharedInFlight<number>();
    await expect(share("a", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await share("a", async () => 5)).toBe(5);
  });
});

describe("throttledProgress", () => {
  it("writes at most once per interval and never waits on the caller", async () => {
    let clock = 0;
    const written: number[] = [];
    const progress = throttledProgress(async (value) => { written.push(value); }, 1_000, () => clock);
    progress.report(41);
    progress.report(45);
    clock = 500;
    progress.report(50);
    clock = 1_000;
    progress.report(60);
    await progress.settle();
    expect(written).toEqual([41, 60]);
  });

  it("swallows a failed write", async () => {
    const progress = throttledProgress(async () => { throw new Error("contention"); }, 0);
    progress.report(50);
    await expect(progress.settle()).resolves.toBeUndefined();
  });
});

describe("ttsConcurrency", () => {
  it("reads the setting with a safe default and cap", () => {
    expect(ttsConcurrency("")).toBe(8);
    expect(ttsConcurrency("nope")).toBe(8);
    expect(ttsConcurrency("0")).toBe(8);
    expect(ttsConcurrency("4")).toBe(4);
    expect(ttsConcurrency("100")).toBe(24);
  });
});
