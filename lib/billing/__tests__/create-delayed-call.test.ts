import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDelayedCall } from "@/lib/billing/create-delayed-call";

const DELAY_MS = 5000;

describe("createDelayedCall", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("calls once, only after the delay", () => {
    const call = vi.fn();

    createDelayedCall(call, DELAY_MS).schedule();
    vi.advanceTimersByTime(DELAY_MS - 1);
    expect(call).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DELAY_MS * 3);

    expect(call).toHaveBeenCalledTimes(1);
  });

  it("starts the wait over when asked again", () => {
    const call = vi.fn();
    const delayed = createDelayedCall(call, DELAY_MS);

    delayed.schedule();
    vi.advanceTimersByTime(DELAY_MS - 1);
    delayed.schedule();
    vi.advanceTimersByTime(DELAY_MS - 1);
    expect(call).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(call).toHaveBeenCalledTimes(1);
  });

  it("does not call after a cancel", () => {
    const call = vi.fn();
    const delayed = createDelayedCall(call, DELAY_MS);

    delayed.schedule();
    delayed.cancel();
    vi.advanceTimersByTime(DELAY_MS);

    expect(call).not.toHaveBeenCalled();
  });
});
