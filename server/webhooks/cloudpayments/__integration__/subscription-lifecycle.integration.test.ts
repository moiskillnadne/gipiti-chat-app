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
import { getApiPaymentProgress } from "@/server/modules/api-keys/get-api-payment-progress";
import { cancelSubscription } from "@/server/modules/subscription/cancel-subscription";
import { closeSupersededSubscriptions } from "@/server/modules/subscription/close-superseded-subscriptions";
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
  allowWrites,
  DAY_MS,
  deliver,
  failWrites,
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

const HOUR_MS = 60 * 60 * 1000;
const LEFT_IN_POOL = 100;
const DEBT_MINOR = 50_000;

let plan: SeededPlan;

/** A subscriber whose monthly renewal is due. */
const arrangeDue = async () => {
  const userId = await seedUserWithBalance({
    subscriptionAmount: LEFT_IN_POOL,
  });
  const row = await seedSubscriptionRow({
    userId,
    planId: plan.id,
    periodEndInDays: 0.01,
    boughtDaysAgo: 30,
  });

  return { userId, row, externalId: row.externalSubscriptionId as string };
};

const readPool = async (userId: string): Promise<number> =>
  (await readBalance(userId)).subscriptionAmount;

const refundPayload = (
  userId: string,
  paymentTransactionId: number,
  refundedAt: Date = new Date()
): Record<string, unknown> => ({
  AccountId: userId,
  Amount: PLAN_PRICE_MINOR / 100,
  TransactionId: paymentTransactionId * 100,
  PaymentTransactionId: paymentTransactionId,
  DateTime: providerDate(refundedAt),
});

describe("subscription lifecycle against a real database", () => {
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
    await allowWrites();
    await db.delete(subscriptionPrice);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  describe("the notification of a recurrent that was only created", () => {
    it("does not refill the pool or repay debt again after a late pay", async () => {
      // Arrange: the purchase is notified two hours late.
      const userId = await seedUserWithBalance({ topupAmount: -DEBT_MINOR });
      const externalId = `sc_${randomUUID()}`;
      await deliver(
        "pay",
        payPayload({
          userId,
          plan,
          externalId,
          transactionId: 1,
          chargedAt: new Date(Date.now() - 2 * HOUR_MS),
        })
      );
      const afterPay = await readBalance(userId);

      // Act
      const code = await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, successfulCount: 0 })
      );

      // Assert
      expect(code).toBe(0);
      expect(await readBalance(userId)).toEqual(afterPay);
    });

    it("changes nothing after a resume", async () => {
      // Arrange
      const { userId, row, externalId } = await arrangeDue();

      // Act
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, successfulCount: 0 })
      );

      // Assert
      expect(await readSubscriptionRow(row.id)).toEqual(row);
      expect(await readTransactions(userId)).toEqual([]);
    });

    it("gives a past_due row without a recurrent no phantom renewal", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const row = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        status: "past_due",
        externalId: null,
        periodEndInDays: -5,
      });

      // Act
      await deliver(
        "recurrent",
        recurrentPayload({
          userId,
          externalId: `sc_${randomUUID()}`,
          successfulCount: 0,
        })
      );

      // Assert
      expect(await readSubscriptionRow(row.id)).toEqual(row);
      expect(await readTransactions(userId)).toEqual([]);
    });
  });

  describe("a user's cancel", () => {
    it("survives a pay retried after it, and the recurrent is stopped again", async () => {
      // Arrange: pay fails, the user cancels, then the retry comes.
      const { userId, row, externalId } = await arrangeDue();
      const cancelled = stubProvider();
      const pay = payPayload({ userId, plan, externalId, transactionId: 2 });
      await failWrites("PaymentIntent", userId);
      expect(await deliver("pay", pay)).toBe(13);
      await allowWrites();
      await cancelSubscription({ userId });

      // Act
      const codes = [await deliver("pay", pay), await deliver("pay", pay)];

      // Assert: applied, then a duplicate; both stop the recurrent.
      expect(codes).toEqual([0, 0]);
      expect(await readSubscriptionRow(row.id)).toMatchObject({
        status: "active",
        cancelAtPeriodEnd: true,
      });
      expect(await readPool(userId)).toBe(PLAN_PRICE_MINOR);
      expect(cancelled).toEqual([externalId, externalId, externalId]);
    });

    it("survives a pay that records a charge recurrent already applied", async () => {
      // Arrange
      const { userId, row, externalId } = await arrangeDue();
      const chargedAt = new Date();
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, chargedAt })
      );
      const cancelled = stubProvider();
      await cancelSubscription({ userId });

      // Act
      await deliver(
        "pay",
        payPayload({ userId, plan, externalId, transactionId: 3, chargedAt })
      );

      // Assert
      expect((await readSubscriptionRow(row.id)).cancelAtPeriodEnd).toBe(true);
      expect(cancelled).toEqual([externalId, externalId]);
    });

    it("is not lost when it races a renewal", async () => {
      const lostCancels: string[] = [];
      for (let attempt = 0; attempt < 10; attempt++) {
        // Arrange
        const { userId, row, externalId } = await arrangeDue();
        stubProvider();

        // Act
        await Promise.all([
          cancelSubscription({ userId }),
          deliver(
            "pay",
            payPayload({
              userId,
              plan,
              externalId,
              transactionId: 100 + attempt,
            })
          ),
        ]);
        if (!(await readSubscriptionRow(row.id)).cancelAtPeriodEnd) {
          lostCancels.push(row.id);
        }
      }

      // Assert
      expect(lostCancels).toEqual([]);
    });

    it("makes check decline the next renewal charge", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const row = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        cancelAtPeriodEnd: true,
      });

      // Act
      const code = await deliver(
        "check",
        payPayload({
          userId,
          plan,
          externalId: row.externalSubscriptionId as string,
          transactionId: 4,
        })
      );

      // Assert
      expect(code).toBe(13);
    });

    it("does not stop the user buying again after the end", async () => {
      // Arrange: the period is over and the cron has not run yet.
      const userId = await seedUserWithBalance();
      await seedSubscriptionRow({
        userId,
        planId: plan.id,
        cancelAtPeriodEnd: true,
        periodEndInDays: -1,
        boughtDaysAgo: 31,
      });
      const externalId = `sc_${randomUUID()}`;
      const purchase = payPayload({
        userId,
        plan,
        externalId,
        transactionId: 5,
      });
      const { SubscriptionId: _id, ...atCheck } = purchase;

      // Act
      const codes = [
        await deliver("check", atCheck),
        await deliver("pay", purchase),
      ];

      // Assert
      expect(codes).toEqual([0, 0]);
      const [bought] = await db
        .select()
        .from(userSubscription)
        .where(eq(userSubscription.externalSubscriptionId, externalId));
      expect(bought).toMatchObject({
        status: "active",
        cancelAtPeriodEnd: false,
      });
    });
  });

  it("keeps the paid total when a charge that was not credited is refunded", async () => {
    // Arrange: a purchase, then a late charge of the plan it replaced.
    const userId = await seedUserWithBalance();
    const old = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      status: "past_due",
    });
    await deliver(
      "pay",
      payPayload({
        userId,
        plan,
        externalId: `sc_${randomUUID()}`,
        transactionId: 6,
      })
    );
    await deliver(
      "pay",
      payPayload({
        userId,
        plan,
        externalId: old.externalSubscriptionId as string,
        transactionId: 7,
      })
    );

    // Act
    await deliver("refund", refundPayload(userId, 7));

    // Assert
    expect(await getApiPaymentProgress(userId)).toMatchObject({
      paid: { amountMinor: PLAN_PRICE_MINOR },
    });
  });

  it("answers 13 and writes nothing when the plan has no price at renewal", async () => {
    // Arrange
    const { userId, row, externalId } = await arrangeDue();
    const renewal = recurrentPayload({
      userId,
      externalId,
      chargedAt: new Date(),
    });
    await db.update(subscriptionPrice).set({ isActive: false });

    // Act
    const failedCode = await deliver("recurrent", renewal);
    const rowAfterFailure = await readSubscriptionRow(row.id);
    await db.update(subscriptionPrice).set({ isActive: true });
    const retryCode = await deliver("recurrent", renewal);

    // Assert
    expect([failedCode, retryCode]).toEqual([13, 0]);
    expect(rowAfterFailure).toEqual(row);
    expect(await readPool(userId)).toBe(PLAN_PRICE_MINOR);
  });

  it("stops the replaced recurrent when the new plan is refunded before the cron ran", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const old = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      status: "past_due",
      periodEndInDays: 200,
      boughtDaysAgo: 31,
    });
    const oldExternalId = old.externalSubscriptionId as string;
    const externalId = `sc_${randomUUID()}`;
    const failing = new Set([oldExternalId]);
    const cancelled = stubProvider(failing);
    await deliver(
      "pay",
      payPayload({ userId, plan, externalId, transactionId: 8 })
    );
    await deliver("refund", refundPayload(userId, 8));

    // Act
    const checkCode = await deliver(
      "check",
      payPayload({
        userId,
        plan,
        externalId: oldExternalId,
        transactionId: 9,
      })
    );
    const firstRun = await closeSupersededSubscriptions();
    failing.clear();
    const secondRun = await closeSupersededSubscriptions();

    // Assert
    expect(checkCode).toBe(13);
    expect(firstRun).toMatchObject({ closed: 0, failedCount: 1 });
    expect(secondRun).toMatchObject({ closed: 1, failedCount: 0 });
    expect(cancelled).toEqual([externalId, oldExternalId]);
    expect((await readSubscriptionRow(old.id)).status).toBe("cancelled");
  });

  describe("a full refund of a plan that is no longer active", () => {
    it.each(["past_due", "cancelled"] as const)(
      "stops the replaced recurrents when the refunded plan is %s",
      async (status) => {
        // Arrange: the new plan was paid, then stopped being active.
        const userId = await seedUserWithBalance();
        const old = await seedSubscriptionRow({
          userId,
          planId: plan.id,
          status: "past_due",
          boughtDaysAgo: 31,
        });
        const externalId = `sc_${randomUUID()}`;
        const cancelled = stubProvider();
        await deliver(
          "pay",
          payPayload({ userId, plan, externalId, transactionId: 14 })
        );
        await db
          .update(userSubscription)
          .set({ status })
          .where(eq(userSubscription.externalSubscriptionId, externalId));

        // Act
        const code = await deliver("refund", refundPayload(userId, 14));
        await closeSupersededSubscriptions();

        // Assert
        expect(code).toBe(0);
        expect((await readSubscriptionRow(old.id)).status).toBe("cancelled");
        expect(cancelled).toContain(old.externalSubscriptionId);
        const statuses = (await readUserSubscriptions(userId)).map(
          (row) => row.status
        );
        expect(statuses).toEqual(["cancelled", "cancelled"]);
      }
    );

    it("leaves a newer plan in retry alone when an older one is refunded", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const externalId = `sc_${randomUUID()}`;
      stubProvider();
      await deliver(
        "pay",
        payPayload({
          userId,
          plan,
          externalId,
          transactionId: 15,
          chargedAt: new Date(Date.now() - DAY_MS),
        })
      );
      await db.update(userSubscription).set({ status: "cancelled" });
      const newer = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        status: "past_due",
        boughtDaysAgo: 0,
      });

      // Act
      await deliver("refund", refundPayload(userId, 15));

      // Assert
      expect(await readSubscriptionRow(newer.id)).toEqual(newer);
    });
  });

  describe("two purchases charged in the same second", () => {
    it("retires only the one that is not active, and its recurrent", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const chargedAt = new Date();
      const cancelled = stubProvider();
      const first = `sc_${randomUUID()}`;
      const second = `sc_${randomUUID()}`;
      await deliver(
        "pay",
        payPayload({
          userId,
          plan,
          externalId: first,
          transactionId: 10,
          chargedAt,
        })
      );
      await deliver(
        "pay",
        payPayload({
          userId,
          plan,
          externalId: second,
          transactionId: 11,
          chargedAt,
        })
      );

      // Act
      const run = await closeSupersededSubscriptions();

      // Assert
      expect(run).toMatchObject({ closed: 1, failedCount: 0 });
      expect(cancelled).toEqual([first]);
      const statuses = (await readUserSubscriptions(userId)).map(
        (row) => `${row.externalSubscriptionId}:${row.status}`
      );
      expect(statuses.sort()).toEqual(
        [`${first}:cancelled`, `${second}:active`].sort()
      );
    });
  });

  describe("a refund that arrives before the retry of its pay", () => {
    it("is asked for again, and ends right after pay credits", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const pay = payPayload({
        userId,
        plan,
        externalId: `sc_${randomUUID()}`,
        transactionId: 12,
      });
      const refund = refundPayload(userId, 12);
      stubProvider();
      await failWrites("PaymentIntent", userId);
      const payCode = await deliver("pay", pay);
      await allowWrites();

      // Act
      const codes = [
        payCode,
        await deliver("refund", refund),
        await deliver("pay", pay),
        await deliver("refund", refund),
      ];

      // Assert
      expect(codes).toEqual([13, 13, 0, 0]);
      expect(await readPool(userId)).toBe(0);
      expect(await readUserSubscriptions(userId)).toMatchObject([
        { status: "cancelled" },
      ]);
    });

    it("is still asked for again after a day and a half", async () => {
      // Arrange
      const userId = await seedUserWithBalance();

      // Act
      const code = await deliver(
        "refund",
        refundPayload(userId, 16, new Date(Date.now() - 36 * HOUR_MS))
      );

      // Assert
      expect(code).toBe(13);
    });

    it("is acknowledged and logged once the retries of pay are over", async () => {
      // Arrange
      const userId = await seedUserWithBalance();

      // Act
      const code = await deliver(
        "refund",
        refundPayload(userId, 13, new Date(Date.now() - 2 * DAY_MS))
      );

      // Assert
      expect(code).toBe(0);
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining("CRITICAL")
      );
    });
  });
});
