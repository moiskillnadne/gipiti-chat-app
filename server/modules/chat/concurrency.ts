/** Runs `task` over `items`, at most `limit` at a time; results keep the order. */
export const mapWithLimit = async <Item, Result>(
  items: Item[],
  limit: number,
  task: (item: Item) => Promise<Result>
): Promise<Result[]> => {
  const results: Result[] = new Array(items.length);
  let nextIndex = 0;
  const worker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
  return results;
};

/** Thrown by `Semaphore.run` when too many tasks are already waiting. */
export class SemaphoreFullError extends Error {
  constructor() {
    super("Too many tasks are waiting");
    this.name = "SemaphoreFullError";
  }
}

export type Semaphore = {
  run: <Result>(task: () => Promise<Result>) => Promise<Result>;
  /** True when a new task would be refused. */
  isFull: () => boolean;
};

/**
 * A counting semaphore: `run` starts a task once fewer than `maxRunning` are
 * in flight and frees the place when it ends, even by rejection. At most
 * `maxWaiting` tasks may wait; one more is refused with `SemaphoreFullError`.
 */
export const createSemaphore = (
  maxRunning: number,
  maxWaiting: number = Number.POSITIVE_INFINITY
): Semaphore => {
  let running = 0;
  const waiting: Array<() => void> = [];

  const isFull = (): boolean =>
    running >= maxRunning && waiting.length >= maxWaiting;

  const acquire = async (): Promise<void> => {
    if (isFull()) {
      throw new SemaphoreFullError();
    }
    if (running < maxRunning) {
      running += 1;
      return;
    }
    // The place is handed over by `release`, so `running` stays unchanged.
    await new Promise<void>((resolve) => waiting.push(resolve));
  };

  const release = (): void => {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      running -= 1;
    }
  };

  return {
    isFull,
    run: async (task) => {
      await acquire();
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
};
