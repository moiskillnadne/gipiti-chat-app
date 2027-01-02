import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DISCOUNT_OFFER_TIMEOUT_MS,
  loadSubscription,
} from "@/server/api/v1/me/subscription/load-subscription";
import { readRetentionDiscountFlag } from "@/server/http/read-retention-discount-flag";
import {
  type DiscountOffer,
  getDiscountOffer,
} from "@/server/modules/subscription/discount/get-discount-offer";
import {
  getSubscriptionSummary,
  type SubscriptionSummary,
} from "@/server/modules/subscription/get-subscription-summary";

vi.mock("@/server/http/read-retention-discount-flag", () => ({
  readRetentionDiscountFlag: vi.fn(),
}));
vi.mock("@/server/modules/subscription/discount/get-discount-offer", () => ({
  getDiscountOffer: vi.fn(),
}));
vi.mock("@/server/modules/subscription/get-subscription-summary", () => ({
  getSubscriptionSummary: vi.fn(),
}));
vi.mock("@/server/modules/billing/debit-model-name", () => ({
  modelDisplayName: vi.fn(),
}));
vi.mock("@/server/modules/billing/describe-transaction", () => ({
  describeTransaction: vi.fn(),
}));

const USER_ID = "user-1";
const FIRST_CHARGE = new Date("2026-04-01T00:00:00.000Z");
const SECOND_CHARGE = new Date("2026-05-01T00:00:00.000Z");
const FULL_PRICE_DATE = new Date("2026-07-01T00:00:00.000Z");
const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const SUMMARY: SubscriptionSummary = {
  planCode: "basic_monthly",
  displayName: "Basic",
  billingPeriod: "monthly",
  status: "active",
  state: "active",
  currentPeriodStart: new Date("2026-03-01T00:00:00.000Z"),
  currentPeriodEnd: FIRST_CHARGE,
  cancelAtPeriodEnd: false,
  cancelledAt: null,
  currencyCode: "RUB",
  priceMinor: 99_900,
  nextPayment: { date: FIRST_CHARGE, amountMinor: 99_900 },
  cardMask: null,
  discount: null,
};

const OFFER: DiscountOffer = {
  currencyCode: "RUB",
  discountedPriceMinor: 69_900,
  fullPriceMinor: 99_900,
  totalCharges: 3,
  chargeDates: [FIRST_CHARGE, SECOND_CHARGE],
  fullPriceDate: FULL_PRICE_DATE,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.mocked(getSubscriptionSummary).mockResolvedValue(SUMMARY);
  vi.mocked(readRetentionDiscountFlag).mockResolvedValue(true);
  vi.mocked(getDiscountOffer).mockResolvedValue(OFFER);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadSubscription", () => {
  it("adds the offer in money and ISO dates", async () => {
    const subscription = await loadSubscription(USER_ID);

    expect(subscription?.discountOffer).toEqual({
      price: rub(69_900),
      fullPrice: rub(99_900),
      totalCharges: 3,
      chargeDates: [FIRST_CHARGE.toISOString(), SECOND_CHARGE.toISOString()],
      fullPriceDate: FULL_PRICE_DATE.toISOString(),
    });
  });

  it("shows a discount already taken whatever the flag says", async () => {
    vi.mocked(readRetentionDiscountFlag).mockResolvedValue(false);
    vi.mocked(getDiscountOffer).mockResolvedValue(null);
    vi.mocked(getSubscriptionSummary).mockResolvedValue({
      ...SUMMARY,
      nextPayment: { date: FIRST_CHARGE, amountMinor: null },
      discount: {
        status: "pending",
        currencyCode: "RUB",
        discountedPriceMinor: 69_900,
        fullPriceMinor: 99_900,
        totalCharges: 3,
        chargesLeft: 2,
        chargeDates: [FIRST_CHARGE, SECOND_CHARGE],
        fullPriceDate: FULL_PRICE_DATE,
      },
    });

    const subscription = await loadSubscription(USER_ID);

    expect(subscription?.discount).toEqual({
      status: "pending",
      price: rub(69_900),
      chargesLeft: 2,
      totalCharges: 3,
      chargeDates: [FIRST_CHARGE.toISOString(), SECOND_CHARGE.toISOString()],
      fullPriceDate: FULL_PRICE_DATE.toISOString(),
    });
    expect(subscription?.nextPayment?.amount).toBeNull();
    expect(subscription?.discountOffer).toBeNull();
  });

  it("gives no offer with the flag off", async () => {
    vi.mocked(readRetentionDiscountFlag).mockResolvedValue(false);

    const subscription = await loadSubscription(USER_ID);

    expect(subscription?.discountOffer).toBeNull();
  });

  it("does not ask for the flag when there is nothing to offer", async () => {
    vi.mocked(getDiscountOffer).mockResolvedValue(null);

    await loadSubscription(USER_ID);

    expect(readRetentionDiscountFlag).not.toHaveBeenCalled();
  });

  it("answers without an offer when it cannot be read", async () => {
    vi.mocked(getDiscountOffer).mockRejectedValue(new Error("down"));

    const subscription = await loadSubscription(USER_ID);

    expect(subscription).toMatchObject({
      state: "active",
      discountOffer: null,
    });
    expect(console.warn).toHaveBeenCalled();
  });

  it("stops waiting for the offer after its deadline", async () => {
    vi.useFakeTimers();
    vi.mocked(getDiscountOffer).mockReturnValue(
      new Promise(() => {
        // Never answers.
      })
    );

    const loading = loadSubscription(USER_ID);
    await vi.advanceTimersByTimeAsync(DISCOUNT_OFFER_TIMEOUT_MS);

    expect((await loading)?.discountOffer).toBeNull();
  });
});
