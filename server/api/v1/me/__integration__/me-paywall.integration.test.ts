import { randomUUID } from "node:crypto";

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { GET } from "@/app/api/v1/[[...rest]]/route";
import { isPaywallEnabled } from "@/server/flags";
import {
  seedTransaction,
  seedUserInCurrency,
} from "@/server/modules/billing/__integration__/seed-billing-data";
import { loadPaywall } from "@/server/modules/paywall/load-paywall";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCardPayment,
  seedCurrency,
} from "@/tests/integration/helpers";
import {
  seedPricedPlan,
  seedSubscriptionRow,
} from "@/tests/integration/subscription-scenarios";

const PAYMENT_MINOR = 50_000;

const seedAccount = (currencyCode = "RUB"): Promise<string> =>
  seedUserInCurrency({ currencyCode });

const readIsEligible = async (userId: string): Promise<boolean | undefined> =>
  (await loadPaywall(userId))?.isEligible;

describe("GET /me/paywall against a real database", () => {
  beforeEach(async () => {
    // The flag service is outside the process; the flag is on in these tests.
    vi.spyOn(isPaywallEnabled, "run").mockResolvedValue(true);
    await resetMoneyTables();
    await seedCurrency();
    await seedCurrency("USD");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("is eligible for a new account", async () => {
    const userId = await seedAccount();

    const paywall = await loadPaywall(userId);

    expect(paywall).toMatchObject({
      isEligible: true,
      isPreviewAllowed: false,
      topupBounds: { currencyCode: "RUB" },
    });
  });

  it("is not eligible after a top-up", async () => {
    const userId = await seedAccount();
    await seedCardPayment(userId, PAYMENT_MINOR);

    expect(await readIsEligible(userId)).toBe(false);
  });

  it("is not eligible with a running subscription", async () => {
    const userId = await seedAccount();
    const plan = await seedPricedPlan();
    await seedSubscriptionRow({ userId, planId: plan.id });

    expect(await readIsEligible(userId)).toBe(false);
  });

  it("is eligible again once the payment is fully refunded", async () => {
    const userId = await seedAccount();
    await seedCardPayment(userId, PAYMENT_MINOR);
    await seedTransaction({
      userId,
      createdAt: "2026-01-02 12:00:00",
      type: "refund",
      pool: "topup",
      amount: -PAYMENT_MINOR,
      referenceId: randomUUID(),
      metadata: { refundedAmount: PAYMENT_MINOR },
    });

    expect(await readIsEligible(userId)).toBe(true);
  });

  it("is not eligible with a balance in another currency", async () => {
    const userId = await seedAccount("USD");

    expect(await readIsEligible(userId)).toBe(false);
  });

  it("answers a signed-out caller 401", async () => {
    const response = await GET(
      new Request("http://localhost/api/v1/me/paywall", {
        headers: { authorization: "Bearer not-a-token" },
      })
    );

    expect(response.status).toBe(401);
  });
});
