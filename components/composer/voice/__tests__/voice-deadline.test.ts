import { afterEach, describe, expect, it, vi } from "vitest";

import { createVoiceDeadline } from "@/components/composer/voice/voice-deadline";

describe("createVoiceDeadline", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts on cancel, also one that happened before", () => {
    const cancel = new AbortController();
    const first = createVoiceDeadline(cancel.signal, 1000);

    cancel.abort();
    const second = createVoiceDeadline(cancel.signal, 1000);

    expect([first.signal.aborted, second.signal.aborted]).toEqual([true, true]);
    first.dispose();
    second.dispose();
  });

  it("leaves no timer and no listener behind", () => {
    vi.useFakeTimers();
    const cancel = new AbortController();
    const deadline = createVoiceDeadline(cancel.signal, 1000);

    deadline.dispose();
    cancel.abort();

    expect(vi.getTimerCount()).toBe(0);
    expect(deadline.signal.aborted).toBe(false);
  });
});
