import { describe, expect, it, vi } from "vitest";

import type { UserSubscription } from "@/server/db/schema";

import { API_DEBT_GRACE_MS, isEntitledToApiDebt } from "../may-take-api-debt";

vi.mock("@/server/db/connection", () => ({ db: {} }));

const NOW = new Date("2026-12-08T12:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;

const buildSubscription = (
  overrides: Partial<UserSubscription>
): UserSubscription =>
  ({
    status: "active",
    cancelAtPeriodEnd: false,
    currentPeriodEnd: new Date(NOW.getTime() + DAY_MS),
    ...overrides,
  }) as UserSubscription;

describe("isEntitledToApiDebt", () => {
  it("allows an active subscription inside its period", () => {
    expect(
      isEntitledToApiDebt({ subscription: buildSubscription({}), now: NOW })
    ).toBe(true);
  });

  it("allows a cancelled subscription whose paid period still runs", () => {
    const subscription = buildSubscription({ cancelAtPeriodEnd: true });

    expect(isEntitledToApiDebt({ subscription, now: NOW })).toBe(true);
  });

  it("allows an active row 2 days past its period end", () => {
    const subscription = buildSubscription({
      currentPeriodEnd: new Date(NOW.getTime() - 2 * DAY_MS),
    });

    expect(isEntitledToApiDebt({ subscription, now: NOW })).toBe(true);
  });

  it("refuses an active row 4 days past its period end", () => {
    const subscription = buildSubscription({
      currentPeriodEnd: new Date(NOW.getTime() - 4 * DAY_MS),
    });

    expect(isEntitledToApiDebt({ subscription, now: NOW })).toBe(false);
  });

  it("refuses at exactly the end of the grace", () => {
    const subscription = buildSubscription({
      currentPeriodEnd: new Date(NOW.getTime() - API_DEBT_GRACE_MS),
    });

    expect(isEntitledToApiDebt({ subscription, now: NOW })).toBe(false);
  });

  it("refuses a past_due subscription", () => {
    const subscription = buildSubscription({ status: "past_due" });

    expect(isEntitledToApiDebt({ subscription, now: NOW })).toBe(false);
  });

  it("refuses an account with no subscription", () => {
    expect(isEntitledToApiDebt({ subscription: null, now: NOW })).toBe(false);
  });
});
