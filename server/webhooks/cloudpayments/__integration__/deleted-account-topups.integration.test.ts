/**
 * Top-ups of a deleted account, and the refunds of what it was charged.
 */

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import { subscriptionPrice } from "@/server/db/schema";
import {
  arrangePurchase,
  arrangeTopup,
  markDeleted,
  NOTHING,
  payDuringDeletion,
  readAlerts,
  readMoney,
  refundPayload,
  TOPUP_MINOR,
} from "@/tests/integration/deleted-account-scenarios";
import {
  closeDatabaseConnection,
  readBalance,
  readPaymentIntent,
  readTransactions,
  readUserSubscriptions,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";
import {
  deliver,
  PLAN_PRICE_MINOR,
  type SeededPlan,
  seedPricedPlan,
  stubProvider,
} from "@/tests/integration/subscription-scenarios";

let plan: SeededPlan;

describe("top-ups and refunds of a deleted account", () => {
  beforeEach(async () => {
    await db.delete(subscriptionPrice);
    await resetMoneyTables();
    await seedCurrency();
    plan = await seedPricedPlan();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete(subscriptionPrice);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("credits nothing for a top-up deleted between check and pay, and repeats the same alert", async () => {
    // Arrange
    const { userId, intent, payload } = await arrangeTopup();
    const checkCode = await deliver("check", payload);
    await markDeleted(userId);

    // Act
    const codes = [
      ...(await Promise.all([
        deliver("pay", payload),
        deliver("pay", payload),
      ])),
      await deliver("pay", payload),
    ];

    // Assert
    expect(checkCode).toBe(0);
    expect(codes).toEqual([0, 0, 0]);
    expect(await readMoney(userId)).toEqual(NOTHING);
    expect(await readPaymentIntent(intent.id)).toMatchObject({
      status: "succeeded",
      externalTransactionId: "200",
      metadata: { isNotCredited: true },
    });
    // The parallel loser may or may not alert; the later repeat does.
    const alerts = readAlerts();
    expect(alerts.length).toBeGreaterThanOrEqual(2);
    expect(new Set(alerts.map(({ dedupeId }) => dedupeId))).toEqual(
      new Set(["deleted_account_charged:200"])
    );
    expect(alerts[0]).toMatchObject({ transactionId: "200", userId });
  });

  it("decides a top-up under the balance lock", async () => {
    // Arrange
    const { userId, payload } = await arrangeTopup();

    // Act
    const code = await payDuringDeletion({ userId, payload, lock: "balance" });

    // Assert
    expect(code).toBe(0);
    expect(await readMoney(userId)).toEqual(NOTHING);
    expect(readAlerts()).toHaveLength(1);
  });

  it.each([
    ["a purchase", () => arrangePurchase(plan), 100, PLAN_PRICE_MINOR],
    ["a top-up", arrangeTopup, 200, TOPUP_MINOR],
  ] as const)(
    "takes nothing off the balance for the refund of %s",
    async (_label, arrange, paymentId, amount) => {
      // Arrange
      const { userId, payload } = await arrange();
      stubProvider();
      await markDeleted(userId);
      await deliver("pay", payload);
      vi.mocked(console.error).mockClear();

      // Act
      const code = await deliver(
        "refund",
        refundPayload(userId, paymentId, amount)
      );

      // Assert
      expect(code).toBe(0);
      expect(await readMoney(userId)).toEqual(NOTHING);
      expect(await readTransactions(userId)).toMatchObject([
        { type: "refund", amount: 0 },
      ]);
      expect(await readUserSubscriptions(userId)).toEqual([]);
      expect(readAlerts()).toEqual([]);
    }
  );

  it("credits the top-up of a live account as before", async () => {
    // Arrange
    const { userId, payload } = await arrangeTopup();

    // Act
    const codes = [
      await deliver("check", payload),
      await deliver("pay", payload),
    ];

    // Assert
    expect(codes).toEqual([0, 0]);
    expect((await readBalance(userId)).topupAmount).toBe(TOPUP_MINOR);
    expect(readAlerts()).toEqual([]);
  });
});
