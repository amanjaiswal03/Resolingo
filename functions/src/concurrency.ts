/** Run `mapper` over `items` with at most `limit` calls in flight, keeping the input order in the result. */
export async function mapConcurrent<T, R>(items: T[], limit: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await mapper(items[index]!, index);
    }
  }));
  return results;
}

/**
 * Calls with the same key share one promise while it runs. A lesson says the
 * same sentence several times (speaker, repeat after, once more), and those
 * clips render at the same moment: without this each one misses the cache and
 * pays for its own speech call.
 */
export function sharedInFlight<R>(): (key: string, run: () => Promise<R>) => Promise<R> {
  const running = new Map<string, Promise<R>>();
  return (key, run) => {
    const existing = running.get(key);
    if (existing) return existing;
    const started = run().finally(() => {
      if (running.get(key) === started) running.delete(key);
    });
    running.set(key, started);
    return started;
  };
}

/**
 * Write progress at most once per `intervalMs`, without making the caller wait.
 * Every clip used to await its own write to the lesson document, so each render
 * slot sat idle on Firestore and the single document took several writes a second.
 */
export function throttledProgress(
  write: (progress: number) => Promise<unknown>,
  intervalMs: number,
  now: () => number = Date.now,
): { report: (progress: number) => void; settle: () => Promise<void> } {
  let lastWrite = Number.NEGATIVE_INFINITY;
  let latest: number | undefined;
  let chain: Promise<unknown> = Promise.resolve();
  const send = (progress: number) => {
    lastWrite = now();
    // Progress is a hint for the waiting screen. A failed write must never fail the lesson.
    chain = chain.then(() => write(progress)).catch(() => undefined);
  };
  return {
    report(progress) {
      latest = latest === undefined ? progress : Math.max(latest, progress);
      if (now() - lastWrite >= intervalMs) send(latest);
    },
    /** Wait for writes already sent, so none lands after the lesson is published. */
    async settle() {
      await chain;
    },
  };
}

const DEFAULT_TTS_CONCURRENCY = 8;

/** How many clips one lesson renders at once, from the TTS_CONCURRENCY setting. */
export function ttsConcurrency(value: string): number {
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, 24) : DEFAULT_TTS_CONCURRENCY;
}
