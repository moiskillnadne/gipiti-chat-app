import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStillnessWatch,
  STILL_THINKING_MS,
} from "../create-stillness-watch";

const buildWatch = (since?: number) => {
  const onStill = vi.fn<(newsKey: string) => void>();
  const stillness = createStillnessWatch({
    delayMs: STILL_THINKING_MS,
    onStill,
    since,
  });

  return { stillness, onStill };
};

describe("createStillnessWatch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("tells which news stayed the latest for the delay", () => {
    const { stillness, onStill } = buildWatch();

    stillness.watch("a");
    vi.advanceTimersByTime(STILL_THINKING_MS - 1);
    expect(onStill).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onStill.mock.calls).toEqual([["a"]]);
  });

  it("starts over when there is news", () => {
    const { stillness, onStill } = buildWatch();
    stillness.watch("a");
    vi.advanceTimersByTime(8000);

    stillness.watch("b");
    vi.advanceTimersByTime(8000);

    expect(onStill).not.toHaveBeenCalled();
  });

  it("does not start over when the same news is told again", () => {
    const { stillness, onStill } = buildWatch();
    stillness.watch("a");
    vi.advanceTimersByTime(8000);

    stillness.watch("a");
    vi.advanceTimersByTime(STILL_THINKING_MS - 8000);

    expect(onStill).toHaveBeenCalledWith("a");
  });

  it("counts the wait from an earlier start", () => {
    const { stillness, onStill } = buildWatch(Date.now() - 10_000);

    stillness.watch("a");
    vi.advanceTimersByTime(2000);

    expect(onStill).toHaveBeenCalledWith("a");
  });

  it("leaves no timer behind after dispose", () => {
    const { stillness } = buildWatch();
    stillness.watch("a");

    stillness.dispose();

    expect(vi.getTimerCount()).toBe(0);
  });
});
