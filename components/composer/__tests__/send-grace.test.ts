import { describe, expect, it } from "vitest";

import { isInSendGrace, SEND_GRACE_AFTER_STOP_MS } from "../send-grace";

describe("isInSendGrace", () => {
  it("ignores a click right after the slot switched", () => {
    const readyAtMs = 1000 + SEND_GRACE_AFTER_STOP_MS;

    expect(isInSendGrace(1150, readyAtMs)).toBe(true);
  });

  it("allows a click once the grace period has passed", () => {
    const readyAtMs = 1000 + SEND_GRACE_AFTER_STOP_MS;

    expect(isInSendGrace(readyAtMs, readyAtMs)).toBe(false);
    expect(isInSendGrace(readyAtMs + 1, readyAtMs)).toBe(false);
  });

  it("is open when no stop ever happened", () => {
    expect(isInSendGrace(5, 0)).toBe(false);
  });
});
