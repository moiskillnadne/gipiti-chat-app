import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createQuietWatch, STILL_THINKING_MS } from "../create-quiet-watch";

describe("createQuietWatch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports quiet after twelve seconds without news", () => {
    const onChange = vi.fn();
    const quietWatch = createQuietWatch({ onChange });

    quietWatch.watch("");
    vi.advanceTimersByTime(STILL_THINKING_MS - 1);
    expect(onChange).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("starts over when there is news", () => {
    const onChange = vi.fn();
    const quietWatch = createQuietWatch({ onChange });
    quietWatch.watch("");
    vi.advanceTimersByTime(8000);

    quietWatch.watch("tool-1:active:0");
    vi.advanceTimersByTime(8000);

    expect(onChange.mock.calls).toEqual([[false]]);
  });

  it("does not start over when the same news is told again", () => {
    const onChange = vi.fn();
    const quietWatch = createQuietWatch({ onChange });
    quietWatch.watch("a");
    vi.advanceTimersByTime(8000);

    quietWatch.watch("a");
    vi.advanceTimersByTime(STILL_THINKING_MS - 8000);

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("counts the wait from an earlier start", () => {
    const onChange = vi.fn();
    const quietWatch = createQuietWatch({
      onChange,
      since: Date.now() - 10_000,
    });

    quietWatch.watch("");
    vi.advanceTimersByTime(2000);

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("leaves no timer behind after dispose", () => {
    const quietWatch = createQuietWatch({ onChange: vi.fn() });
    quietWatch.watch("");

    quietWatch.dispose();

    expect(vi.getTimerCount()).toBe(0);
  });
});
