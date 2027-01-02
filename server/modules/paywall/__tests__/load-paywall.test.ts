import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isPaywallEnabled,
  isSubscriptionAltPaymentsEnabled,
  isTopupAltPaymentsEnabled,
} from "@/server/flags";
import { PAYWALL_FLAG_TIMEOUT_MS } from "@/server/http/read-paywall-flag";
import { getBalance } from "@/server/modules/billing/balance";
import { canGetEmailBonus } from "@/server/modules/billing/can-get-email-bonus";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { sumNetCardPaymentsMinor } from "@/server/modules/billing/queries/sum-net-card-payments";
import { loadPaywall } from "@/server/modules/paywall/load-paywall";
import { hasFirstPaymentBonus } from "@/server/modules/referrals/has-first-payment-bonus";
import { holdsSubscription } from "@/server/modules/subscription/holds-subscription";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

vi.mock("@/server/flags", () => ({
  isPaywallEnabled: { run: vi.fn() },
  isSubscriptionAltPaymentsEnabled: { run: vi.fn() },
  isTopupAltPaymentsEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: vi.fn(),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn(),
}));
vi.mock("@/server/modules/billing/queries/sum-net-card-payments", () => ({
  sumNetCardPaymentsMinor: vi.fn(),
}));
vi.mock("@/server/modules/referrals/has-first-payment-bonus", () => ({
  hasFirstPaymentBonus: vi.fn(),
}));
vi.mock("@/server/modules/subscription/holds-subscription", () => ({
  holdsSubscription: vi.fn(),
}));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));

const USER_ID = "user-1";

const OFF = {
  isEligible: false,
  isPreviewAllowed: false,
  isEmailBonusOffered: false,
  hasFirstPaymentBonus: false,
  hasAlternativePaymentMethods: false,
  hasSubscriptionAlternativePaymentMethods: false,
  topupBounds: null,
};

const ACCOUNT_READS = [
  getUserById,
  sumNetCardPaymentsMinor,
  holdsSubscription,
  getBalance,
  canGetEmailBonus,
  hasFirstPaymentBonus,
  getMinorUnits,
];

const seedUser = ({ isTester }: { isTester: boolean }): void => {
  vi.mocked(getUserById).mockResolvedValue({
    id: USER_ID,
    isTester,
  } as Awaited<ReturnType<typeof getUserById>>);
};

describe("loadPaywall", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(isPaywallEnabled.run).mockResolvedValue(true);
    vi.mocked(isTopupAltPaymentsEnabled.run).mockResolvedValue(true);
    vi.mocked(sumNetCardPaymentsMinor).mockResolvedValue(0);
    vi.mocked(holdsSubscription).mockResolvedValue(false);
    vi.mocked(getBalance).mockResolvedValue(null);
    vi.mocked(canGetEmailBonus).mockResolvedValue(true);
    vi.mocked(hasFirstPaymentBonus).mockResolvedValue(true);
    vi.mocked(getMinorUnits).mockResolvedValue(2);
    seedUser({ isTester: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers an eligible account with the facts of the window", async () => {
    const paywall = await loadPaywall(USER_ID);

    expect(paywall).toMatchObject({
      isEligible: true,
      isPreviewAllowed: false,
      isEmailBonusOffered: true,
      hasFirstPaymentBonus: true,
      hasAlternativePaymentMethods: true,
      topupBounds: { currencyCode: "RUB" },
    });
    expect(isPaywallEnabled.run).toHaveBeenCalledWith({
      identify: { user: { id: USER_ID } },
    });
  });

  it("reads nothing about the account with the flag off", async () => {
    vi.mocked(isPaywallEnabled.run).mockResolvedValue(false);

    const paywall = await loadPaywall(USER_ID);

    expect(paywall).toEqual(OFF);
    for (const read of ACCOUNT_READS) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it("counts a flag that cannot be read as off", async () => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.mocked(isPaywallEnabled.run).mockRejectedValue(new Error("no flags"));

    expect(await loadPaywall(USER_ID)).toEqual(OFF);
  });

  it("counts a flag that does not answer in time as off", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.mocked(isPaywallEnabled.run).mockReturnValue(
      new Promise<boolean>(() => {
        // Never answers.
      })
    );

    const pending = loadPaywall(USER_ID);
    await vi.advanceTimersByTimeAsync(PAYWALL_FLAG_TIMEOUT_MS);

    expect(await pending).toEqual(OFF);
  });

  it("reads no more facts for an account that is shown no window", async () => {
    vi.mocked(sumNetCardPaymentsMinor).mockResolvedValue(100);

    const paywall = await loadPaywall(USER_ID);

    expect(paywall).toEqual(OFF);
    expect(canGetEmailBonus).not.toHaveBeenCalled();
    expect(hasFirstPaymentBonus).not.toHaveBeenCalled();
    expect(isTopupAltPaymentsEnabled.run).not.toHaveBeenCalled();
  });

  it("gives a tester who has paid the facts for a preview", async () => {
    seedUser({ isTester: true });
    vi.mocked(sumNetCardPaymentsMinor).mockResolvedValue(100);

    const paywall = await loadPaywall(USER_ID);

    expect(paywall).toMatchObject({
      isEligible: false,
      isPreviewAllowed: true,
      isEmailBonusOffered: true,
      topupBounds: { currencyCode: "RUB" },
    });
  });

  it("counts an unreadable payment methods flag as off", async () => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.mocked(isTopupAltPaymentsEnabled.run).mockRejectedValue(new Error("x"));

    const paywall = await loadPaywall(USER_ID);

    expect(paywall?.isEligible).toBe(true);
    expect(paywall?.hasAlternativePaymentMethods).toBe(false);
  });

  it.each([true, false])(
    "says whether a subscription may skip the card: %s",
    async (isEnabled) => {
      vi.mocked(isSubscriptionAltPaymentsEnabled.run).mockResolvedValue(
        isEnabled
      );

      const paywall = await loadPaywall(USER_ID);

      expect(paywall?.hasSubscriptionAlternativePaymentMethods).toBe(isEnabled);
      expect(paywall?.hasAlternativePaymentMethods).toBe(true);
    }
  );

  it("counts an unreadable subscription methods flag as off", async () => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.mocked(isSubscriptionAltPaymentsEnabled.run).mockRejectedValue(
      new Error("x")
    );

    const paywall = await loadPaywall(USER_ID);

    expect(paywall?.isEligible).toBe(true);
    expect(paywall?.hasSubscriptionAlternativePaymentMethods).toBe(false);
  });

  it.each([
    ["payments", sumNetCardPaymentsMinor],
    ["subscription", holdsSubscription],
    ["balance", getBalance],
  ])("fails when the %s cannot be read", async (_name, read) => {
    vi.mocked(read).mockRejectedValue(new Error("down"));

    await expect(loadPaywall(USER_ID)).rejects.toThrow("down");
  });

  it("is null for an account that does not exist", async () => {
    vi.mocked(getUserById).mockResolvedValue(null);

    expect(await loadPaywall(USER_ID)).toBeNull();
  });
});
