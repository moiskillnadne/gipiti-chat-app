import { describe, expect, it } from "vitest";

import {
  decideRate,
  RATE_JUMP_OVERRIDE_AGE_MS,
} from "@/server/modules/billing/fx-rate-policy";

const NOW = new Date("2026-06-01T12:00:00Z");

const previous = (rate: number, ageMs = 60 * 60 * 1000) => ({
  rate,
  fetchedAt: new Date(NOW.getTime() - ageMs),
});

describe("decideRate", () => {
  it("stores the first rate of a currency", () => {
    expect(decideRate({ newRate: 90, previous: null, now: NOW })).toBe("store");
  });

  it.each([80, 100, 120])("stores a change of at most 20%% (%s)", (newRate) => {
    expect(decideRate({ newRate, previous: previous(100), now: NOW })).toBe(
      "store"
    );
  });

  it.each([79.99, 120.01, 1])("rejects a larger change (%s)", (newRate) => {
    expect(decideRate({ newRate, previous: previous(100), now: NOW })).toBe(
      "reject"
    );
  });

  it("still rejects when the last rate is exactly 24 hours old", () => {
    const stored = previous(100, RATE_JUMP_OVERRIDE_AGE_MS);

    expect(decideRate({ newRate: 200, previous: stored, now: NOW })).toBe(
      "reject"
    );
  });

  it("takes a large change, with an alert, after 24 hours", () => {
    const stored = previous(100, RATE_JUMP_OVERRIDE_AGE_MS + 1);

    expect(decideRate({ newRate: 200, previous: stored, now: NOW })).toBe(
      "store_with_alert"
    );
  });
});
