import { describe, expect, it } from "vitest";

import { toMeDto } from "@/server/api/v1/_mappers/me";
import type { User } from "@/server/db/schema";

const user = {
  id: "user-1",
  email: "user@example.test",
  emailVerified: true,
  isTester: false,
  signupBonusWithheldReason: null,
} as User;

const bonusOf = ({
  hasFirstPaymentBonus,
  currencyCode,
}: {
  hasFirstPaymentBonus: boolean;
  currencyCode: string | null;
}) =>
  toMeDto({
    user,
    hasActiveSubscription: false,
    balance: currencyCode
      ? { currencyCode, subscriptionAmount: 0, topupAmount: 0, total: 0 }
      : null,
    topupBounds: null,
    hasFirstPaymentBonus,
    isAccountDeletionEnabled: false,
  }).firstPaymentBonus;

describe("firstPaymentBonus of GET /me", () => {
  it("states the terms in rubles while the first payment is ahead", () => {
    expect(
      bonusOf({ hasFirstPaymentBonus: true, currencyCode: "RUB" })
    ).toEqual({
      percent: 15,
      max: { amountMinor: 50_000, currencyCode: "RUB" },
      minPayment: { amountMinor: 50_000, currencyCode: "RUB" },
    });
  });

  it.each([
    [false, "RUB"],
    [true, "USD"],
    [true, null],
  ])("is null for %s in %s", (hasFirstPaymentBonus, currencyCode) => {
    expect(bonusOf({ hasFirstPaymentBonus, currencyCode })).toBeNull();
  });
});
