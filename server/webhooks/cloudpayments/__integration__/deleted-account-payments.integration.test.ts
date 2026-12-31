/**
 * Payments of a deleted account against a real database: `check` declines them,
 * and money taken anyway is not credited, is reported to the owner once and its
 * recurrent is stopped. A live account is paid as before.
 */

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
import { subscriptionPrice, userSubscription } from "@/server/db/schema";
import {
  arrangePurchase,
  arrangeTopup,
  markDeleted,
  NOTHING,
  payDuringDeletion,
  readAlerts,
  readIntents,
  readMoney,
} from "@/tests/integration/deleted-account-scenarios";
import {
  closeDatabaseConnection,
  readBalance,
  readTransactions,
  readUserSubscriptions,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import {
  deliver,
  PLAN_PRICE_MINOR,
  payPayload,
  readSubscriptionRow,
  recurrentPayload,
  type SeededPlan,
  seedPricedPlan,
  seedSubscriptionRow,
  stubProvider,
} from "@/tests/integration/subscription-scenarios";

let plan: SeededPlan;

describe("payments of a deleted account", () => {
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

  it("declines a purchase, a renewal and a top-up at check", async () => {
    // Arrange
    const purchase = await arrangePurchase(plan);
    const topup = await arrangeTopup();
    const subscriber = await seedUserWithBalance();
    const row = await seedSubscriptionRow({
      userId: subscriber,
      planId: plan.id,
    });
    await markDeleted(purchase.userId);
    await markDeleted(topup.userId);
    await markDeleted(subscriber);

    // Act
    const codes = [
      await deliver("check", purchase.checkPayload),
      await deliver("check", topup.payload),
      await deliver(
        "check",
        payPayload({
          userId: subscriber,
          plan,
          externalId: row.externalSubscriptionId as string,
          transactionId: 300,
        })
      ),
    ];

    // Assert
    expect(codes).toEqual([13, 13, 13]);
  });

  it("credits nothing for a purchase deleted between check and pay, and repeats the same alert", async () => {
    // Arrange
    const { userId, externalId, payload, checkPayload } =
      await arrangePurchase(plan);
    const cancelled = stubProvider();
    const checkCode = await deliver("check", checkPayload);
    await markDeleted(userId);

    // Act: the pay, its repeat, then the recurrent's own notification.
    const codes = [
      await deliver("pay", payload),
      await deliver("pay", payload),
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, chargedAt: new Date() })
      ),
    ];

    // Assert
    expect(checkCode).toBe(0);
    expect(codes).toEqual([0, 0, 0]);
    expect(await readMoney(userId)).toEqual(NOTHING);
    expect(await readUserSubscriptions(userId)).toEqual([]);
    expect(await readIntents(userId)).toMatchObject([
      { status: "succeeded", metadata: { isNotCredited: true } },
    ]);
    expect(cancelled).toEqual([externalId, externalId]);
    const alert = {
      key: "payment-needs-reconciliation",
      title: "Оплата удалённого аккаунта не зачислена: верните деньги",
      dedupeId: "deleted_account_charged:100",
      problem: "deleted_account_charged",
      transactionId: "100",
      recurrentId: externalId,
      userId,
    };
    // One `dedupeId`, so the owner gets one message an hour.
    expect(readAlerts()).toEqual([alert, alert]);
  });

  it("credits nothing for a monthly charge of a closed subscription", async () => {
    // Arrange: the row as the deletion leaves it.
    const userId = await seedUserWithBalance();
    const row = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      status: "cancelled",
      periodEndInDays: 0,
      boughtDaysAgo: 30,
      cancelAtPeriodEnd: true,
    });
    const externalId = row.externalSubscriptionId as string;
    const cancelled = stubProvider();
    await markDeleted(userId);

    // Act
    const codes = [
      await deliver(
        "pay",
        payPayload({ userId, plan, externalId, transactionId: 400 })
      ),
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, chargedAt: new Date() })
      ),
    ];

    // Assert
    expect(codes).toEqual([0, 0]);
    expect(await readMoney(userId)).toEqual(NOTHING);
    expect(await readSubscriptionRow(row.id)).toEqual(row);
    expect(cancelled).toEqual([externalId]);
    expect(readAlerts()).toHaveLength(1);
  });

  it("reports a test plan charge of a deleted tester and stops it", async () => {
    // Arrange: the deletion has cleared `is_tester`.
    const testPlan = await seedPricedPlan("tester_paid");
    const userId = await seedUserWithBalance();
    const externalId = `sc_${randomUUID()}`;
    const cancelled = stubProvider();
    await markDeleted(userId);

    // Act
    const code = await deliver(
      "pay",
      payPayload({ userId, plan: testPlan, externalId, transactionId: 600 })
    );

    // Assert
    expect(code).toBe(0);
    expect(await readMoney(userId)).toEqual(NOTHING);
    expect(cancelled).toEqual([externalId]);
    expect(readAlerts().map(({ problem }) => problem)).toEqual([
      "deleted_account_charged",
    ]);
  });

  it("tells the owner when the recurrent cannot be stopped", async () => {
    // Arrange
    const { userId, externalId, payload } = await arrangePurchase(plan);
    stubProvider(new Set([externalId]));
    await markDeleted(userId);

    // Act
    const code = await deliver("pay", payload);

    // Assert
    expect(code).toBe(0);
    expect(readAlerts().map(({ key, problem }) => problem ?? key)).toEqual([
      "deleted_account_charged",
      "cloudpayments-write-unknown",
      "recurrent_not_cancelled",
    ]);
  });

  it("keeps a charge recurrent credited before the deletion, and stops it", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const row = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      periodEndInDays: 0,
      boughtDaysAgo: 30,
    });
    const externalId = row.externalSubscriptionId as string;
    const chargedAt = new Date();
    const cancelled = stubProvider();
    await deliver(
      "recurrent",
      recurrentPayload({ userId, externalId, chargedAt })
    );
    await markDeleted(userId);

    // Act
    const code = await deliver("pay", {
      ...payPayload({
        userId,
        plan,
        externalId,
        transactionId: 500,
        chargedAt,
      }),
      Token: "card-token",
    });

    // Assert
    expect(code).toBe(0);
    expect((await readIntents(userId))[0].metadata).not.toHaveProperty(
      "isNotCredited"
    );
    expect(cancelled).toEqual([externalId]);
    // A deleted account keeps no card.
    expect((await readSubscriptionRow(row.id)).cardToken).toBeNull();
    expect(readAlerts()).toEqual([]);
  });

  it("decides a purchase under the subscription lock", async () => {
    // Arrange
    const { userId, payload } = await arrangePurchase(plan);
    stubProvider();

    // Act
    const code = await payDuringDeletion({
      userId,
      payload,
      lock: "subscription",
    });

    // Assert
    expect(code).toBe(0);
    expect(await readMoney(userId)).toEqual(NOTHING);
    expect(readAlerts()).toHaveLength(1);
  });

  describe("a live account", () => {
    it("is checked, paid, renewed and marked past due as before", async () => {
      // Arrange
      const { userId, externalId, payload, checkPayload } =
        await arrangePurchase(plan);

      // Act
      const checkCode = await deliver("check", checkPayload);
      const payCode = await deliver("pay", payload);
      const [bought] = await readUserSubscriptions(userId);
      await db
        .update(userSubscription)
        .set({ lastPaymentDate: new Date(Date.now() - 30 * 86_400_000) })
        .where(eq(userSubscription.id, bought.id));
      const renewalCode = await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, chargedAt: new Date() })
      );
      const failCode = await deliver("fail", {
        AccountId: userId,
        SubscriptionId: externalId,
        Reason: "Declined",
        ReasonCode: 5005,
      });

      // Assert
      expect([checkCode, payCode, renewalCode, failCode]).toEqual([0, 0, 0, 0]);
      expect((await readBalance(userId)).subscriptionAmount).toBe(
        PLAN_PRICE_MINOR
      );
      expect((await readTransactions(userId)).map(({ type }) => type)).toEqual(
        expect.arrayContaining([
          "subscription_purchase",
          "subscription_renewal",
        ])
      );
      expect((await readSubscriptionRow(bought.id)).status).toBe("past_due");
      expect(readAlerts()).toEqual([]);
    });
  });
});
