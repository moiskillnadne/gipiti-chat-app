import { describe, expect, it } from "vitest";

import {
  createSemaphore,
  mapWithLimit,
  SemaphoreFullError,
} from "../concurrency";

const tick = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 5));

describe("mapWithLimit", () => {
  it("keeps the order of the results", async () => {
    const results = await mapWithLimit([30, 1, 10], 2, async (delay) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      return delay;
    });

    expect(results).toEqual([30, 1, 10]);
  });

  it("never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;

    await mapWithLimit([1, 2, 3, 4, 5, 6], 2, async () => {
      running += 1;
      peak = Math.max(peak, running);
      await tick();
      running -= 1;
    });

    expect(peak).toBe(2);
  });
});

describe("createSemaphore", () => {
  it("never runs more tasks than its limit", async () => {
    const semaphore = createSemaphore(2);
    let running = 0;
    let peak = 0;
    const task = async (): Promise<void> => {
      running += 1;
      peak = Math.max(peak, running);
      await tick();
      running -= 1;
    };

    await Promise.all(Array.from({ length: 6 }, () => semaphore.run(task)));

    expect(peak).toBe(2);
  });

  it("frees its place when a task rejects", async () => {
    const semaphore = createSemaphore(1);

    await expect(
      semaphore.run(() => Promise.reject(new Error("boom")))
    ).rejects.toThrow("boom");
    const next = await semaphore.run(async () => "ok");

    expect(next).toBe("ok");
  });

  it("refuses a task when too many are already waiting", async () => {
    const semaphore = createSemaphore(1, 1);
    const running = semaphore.run(tick);
    const waiting = semaphore.run(tick);

    expect(semaphore.isFull()).toBe(true);
    await expect(semaphore.run(tick)).rejects.toBeInstanceOf(
      SemaphoreFullError
    );
    await Promise.all([running, waiting]);
    expect(semaphore.isFull()).toBe(false);
  });
});
