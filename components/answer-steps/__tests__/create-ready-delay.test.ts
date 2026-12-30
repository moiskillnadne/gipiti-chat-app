import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createReadyDelay, READY_DELAY_MS } from "../create-ready-delay";

describe("createReadyDelay", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("says ready only after the delay", () => {
    const onShow = vi.fn<(value: string) => void>();
    const delay = createReadyDelay(onShow);

    delay.push("ready", true);
    vi.advanceTimersByTime(READY_DELAY_MS - 1);
    expect(onShow).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onShow.mock.calls).toEqual([["ready"]]);
  });

  it("never says ready when something takes it back meanwhile", () => {
    const onShow = vi.fn<(value: string) => void>();
    const delay = createReadyDelay(onShow);
    delay.push("ready", true);

    delay.push("stopped", false);
    vi.advanceTimersByTime(READY_DELAY_MS * 2);

    expect(onShow.mock.calls).toEqual([["stopped"]]);
  });
});
