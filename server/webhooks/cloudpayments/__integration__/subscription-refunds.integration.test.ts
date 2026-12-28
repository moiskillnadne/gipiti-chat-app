import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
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
import {
  paymentIntent,
  subscriptionPrice,
  userSubscription,
} from "@/server/db/schema";
import { sumNetCardPaymentsMinor } from "@/server/modules/billing/queries/sum-net-card-payments";
import {
  closeDatabaseConnection,
  readBalance,
  readPaymentIntent,
  readUserSubscriptions,
  resetMoneyTables,
  seedCurrency,
  seedPaymentIntent,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import {
  DAY_MS,
  deliver,
  PLAN_PRICE_MINOR,
  payPayload,
  providerDate,
  readSubscriptionRow,
  recurrentPayload,
  type SeededPlan,
  seedPricedPlan,
  seedSubscriptionRow,
  stubProvider,
} from "@/tests/integration/subscription-scenarios";

const TOPUP_MINOR = 100_000;
const HOUR_MS = 60 * 60 * 1000;

let plan: SeededPlan;

const readPool = async (userId: string): Promise<number> =>
  (await readBalance(userId)).subscriptionAmount;

const refund = (
  userId: string,
  paymentTransactionId: number,
  amountMinor = PLAN_PRICE_MINOR
): Promise<number> =>
  deliver("refund", {
    AccountId: userId,
    Amount: amountMinor / 100,
    TransactionId: paymentTransactionId * 100,
    PaymentTransactionId: paymentTransactionId,
    DateTime: providerDate(),
  });

const readNotCredited = async (userId: string) =>
  (
    await db
      .select()
      .from(paymentIntent)
      .where(eq(paymentIntent.userId, userId))
  ).filter((intent) => intent.metadata?.isNotCredited);

describe("refunds against a real database", () => {
  beforeEach(async () => {
    await db.delete(subscriptionPrice);
    await resetMoneyTables();
    await seedCurrency();
    plan = await seedPricedPlan();
    for (const level of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, level).mockReturnValue(undefined);
    }
  });

  afterEach(async () => {
    await db.delete(subscriptionPrice);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  describe("a charge that pay acknowledged without crediting", () => {
    const topupPay = (
      userId: string,
      sessionId: string,
      transactionId: number,
      amountMinor = TOPUP_MINOR
    ) =>
      deliver("pay", {
        AccountId: userId,
        Amount: amountMinor / 100,
        Currency: "RUB",
        TransactionId: transactionId,
        Data: JSON.stringify({ kind: "topup", sessionId }),
      });

    it("records a second payment of a top-up, whose refund takes nothing", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const intent = await seedPaymentIntent({
        userId,
        kind: "topup",
        amount: TOPUP_MINOR,
      });
      await topupPay(userId, intent.sessionId, 1);

      // Act
      const codes = [
        await topupPay(userId, intent.sessionId, 2),
        await topupPay(userId, intent.sessionId, 2),
        await refund(userId, 2, TOPUP_MINOR),
      ];

      // Assert
      expect(codes).toEqual([0, 0, 0]);
      expect((await readBalance(userId)).topupAmount).toBe(TOPUP_MINOR);
      expect(await readNotCredited(userId)).toHaveLength(1);
      expect(await sumNetCardPaymentsMinor(userId)).toBe(TOPUP_MINOR);
    });

    it("records a top-up of the wrong amount, whose refund takes nothing", async () => {
      // Arrange
      const userId = await seedUserWithBalance({ topupAmount: TOPUP_MINOR });
      const intent = await seedPaymentIntent({
        userId,
        kind: "topup",
        amount: TOPUP_MINOR,
      });
      await topupPay(userId, intent.sessionId, 3, TOPUP_MINOR / 2);

      // Act
      const code = await refund(userId, 3, TOPUP_MINOR / 2);

      // Assert
      expect(code).toBe(0);
      expect((await readBalance(userId)).topupAmount).toBe(TOPUP_MINOR);
      expect((await readPaymentIntent(intent.id)).status).toBe("pending");
    });

    it("records a test plan bought by a non-tester, whose refund takes nothing", async () => {
      // Arrange
      const userId = await seedUserWithBalance({ subscriptionAmount: 500 });
      const testerPlan = await seedPricedPlan("tester_paid");
      await deliver(
        "pay",
        payPayload({
          userId,
          plan: testerPlan,
          externalId: `sc_${randomUUID()}`,
          transactionId: 4,
        })
      );

      // Act
      const code = await refund(userId, 4);

      // Assert
      expect(code).toBe(0);
      expect(await readPool(userId)).toBe(500);
      expect(await readNotCredited(userId)).toHaveLength(1);
    });
  });

  describe("a refund of an older payment", () => {
    it("leaves the pool a newer purchase filled", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      stubProvider();
      for (const transactionId of [5, 6]) {
        await deliver(
          "pay",
          payPayload({
            userId,
            plan,
            externalId: `sc_${randomUUID()}`,
            transactionId,
          })
        );
      }

      // Act
      const codes = [await refund(userId, 5), await refund(userId, 5)];

      // Assert
      expect(codes).toEqual([0, 0]);
      expect(await readPool(userId)).toBe(PLAN_PRICE_MINOR);
      expect(await sumNetCardPaymentsMinor(userId)).toBe(PLAN_PRICE_MINOR);
    });

    it("debits the pool of a payment recurrent applied before pay", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const row = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        periodEndInDays: 0,
        boughtDaysAgo: 30,
      });
      const externalId = row.externalSubscriptionId as string;
      const chargedAt = new Date(Date.now() - 2 * HOUR_MS);
      stubProvider();
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, chargedAt })
      );
      await deliver(
        "pay",
        payPayload({ userId, plan, externalId, transactionId: 7, chargedAt })
      );

      // Act
      await refund(userId, 7);

      // Assert
      expect(await readPool(userId)).toBe(0);
    });
  });

  it("closes the resumed row when its payment is fully refunded", async () => {
    // Arrange: bought, then cancelled and resumed with a new recurrent.
    const userId = await seedUserWithBalance();
    const externalId = `sc_${randomUUID()}`;
    const resumedId = `sc_${randomUUID()}`;
    const cancelled = stubProvider();
    await deliver(
      "pay",
      payPayload({
        userId,
        plan,
        externalId,
        transactionId: 8,
        chargedAt: new Date(Date.now() - DAY_MS),
      })
    );
    await db
      .update(userSubscription)
      .set({ externalSubscriptionId: resumedId });

    // Act
    const code = await refund(userId, 8);

    // Assert
    expect(code).toBe(0);
    expect(cancelled).toEqual([resumedId]);
    expect(await readUserSubscriptions(userId)).toMatchObject([
      { status: "cancelled" },
    ]);
    expect(await readPool(userId)).toBe(0);
  });

  it("leaves a plan bought after the refunded payment's own is gone", async () => {
    // Arrange: the payment's recurrent is on no row, a later plan is active.
    const userId = await seedUserWithBalance();
    await seedPaymentIntent({
      userId,
      kind: "subscription",
      amount: PLAN_PRICE_MINOR,
      status: "succeeded",
      subscriptionId: plan.id,
      externalTransactionId: "9",
      externalSubscriptionId: `sc_${randomUUID()}`,
    });
    const newer = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      boughtDaysAgo: -1,
    });
    const cancelled = stubProvider();

    // Act
    await refund(userId, 9);

    // Assert
    expect(await readSubscriptionRow(newer.id)).toEqual(newer);
    expect(cancelled).toEqual([]);
  });
});
