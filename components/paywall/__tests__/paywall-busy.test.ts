import { describe, expect, it } from "vitest";
import {
  getBusyReason,
  getTypingWaitMs,
  MAX_TYPING_WAIT_MS,
  TYPING_PAUSE_MS,
} from "../paywall-busy";

const NOW = 1_800_000_000_000;

const reasonFor = ({
  sources = [],
  hasOverlay = false,
  sinceKeyMs = TYPING_PAUSE_MS,
}: {
  sources?: string[];
  hasOverlay?: boolean;
  sinceKeyMs?: number;
}): ReturnType<typeof getBusyReason> =>
  getBusyReason({
    busySources: new Set(sources),
    hasOverlay,
    lastKeyAt: NOW - sinceKeyMs,
    now: NOW,
  });

describe("why a window must wait", () => {
  it("has no reason once the typing pause is over", () => {
    expect(reasonFor({})).toBeNull();
  });

  it("calls a recent key alone typing", () => {
    expect(reasonFor({ sinceKeyMs: 100 })).toBe("typing");
  });

  it("names a draft or an overlay before the key", () => {
    expect(reasonFor({ sinceKeyMs: 100, sources: ["composer"] })).toBe(
      "source"
    );
    expect(reasonFor({ sinceKeyMs: 100, hasOverlay: true })).toBe("overlay");
  });
});

describe("waiting for typing to stop", () => {
  const wait = (
    overrides: Partial<Parameters<typeof getTypingWaitMs>[0]> = {}
  ): number | null =>
    getTypingWaitMs({
      reason: "typing",
      lastKeyAt: NOW - 1000,
      now: NOW,
      waitStartedAt: NOW,
      ...overrides,
    });

  it("waits out the rest of the pause", () => {
    expect(wait()).toBe(TYPING_PAUSE_MS - 1000);
  });

  it("gives up for anything but typing", () => {
    expect(wait({ reason: "source" })).toBeNull();
    expect(wait({ reason: "overlay" })).toBeNull();
  });

  it("gives up when the wait would pass the limit", () => {
    expect(wait({ waitStartedAt: NOW - MAX_TYPING_WAIT_MS + 1000 })).toBeNull();
  });
});
