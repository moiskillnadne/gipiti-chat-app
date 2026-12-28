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
  balance,
  paymentIntent,
  subscriptionPrice,
  userSubscription,
} from "@/server/db/schema";
import { getSubscriptionSummary } from "@/server/modules/subscription/get-subscription-summary";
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
  readSubscriptionRow,
  recurrentPayload,
  type SeededPlan,
  seedPricedPlan,
  seedSubscriptionRow,
  stubProvider,
} from "@/tests/integration/subscription-scenarios";

const HOUR_MS = 60 * 60 * 1000;
const LEFT_IN_POOL = 100;

const readIntents = (userId: string) =>
  db.select().from(paymentIntent).where(eq(paymentIntent.userId, userId));

const spendPool = async (userId: string): Promise<void> => {
  await db
    .update(balance)
    .set({ subscriptionAmount: LEFT_IN_POOL })
    .where(eq(balance.userId, userId));
};

/** A subscriber whose monthly period has just ended: a renewal is due. */
const arrangeRenewal = async () => {
  const userId = await seedUserWithBalance();
  const row = await seedSubscriptionRow({
    userId,
    planId: plan.id,
    periodEndInDays: 0,
    boughtDaysAgo: 30,
  });
  const externalId = row.externalSubscriptionId as string;

  return { userId, externalId, row };
};

/** Days left in the row's period: about a month after one renewal. */
const readDaysLeft = async (rowId: string): Promise<number> => {
  const row = await readSubscriptionRow(rowId);

  return (row.currentPeriodEnd.getTime() - Date.now()) / DAY_MS;
};

const ONE_MONTH_DAYS = { min: 27, max: 32 };

let plan: SeededPlan;

describe("subscription charges against a real database", () => {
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

  // Prices reference the currency, which other suites delete.
  afterEach(async () => {
    await allowWrites();
    await db.delete(subscriptionPrice);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  describe("pay is all or nothing", () => {
    it.each(["Transaction", "PaymentIntent"] as const)(
      "writes nothing when the %s write fails, and the retry applies it once",
      async (table) => {
        // Arrange
        const userId = await seedUserWithBalance();
        const payload = payPayload({
          userId,
          plan,
          externalId: `sc_${randomUUID()}`,
          transactionId: 1,
        });
        await failWrites(table, userId);

        // Act
        const failedCode = await deliver("pay", payload);
        const afterFailure = {
          rows: await readUserSubscriptions(userId),
          pool: (await readBalance(userId)).subscriptionAmount,
          transactions: await readTransactions(userId),
          intents: await readIntents(userId),
        };
        await allowWrites();
        const retryCode = await deliver("pay", payload);

        // Assert
        expect(failedCode).toBe(13);
        expect(afterFailure).toEqual({
          rows: [],
          pool: 0,
          transactions: [],
          intents: [],
        });
        expect(retryCode).toBe(0);
        expect(await readUserSubscriptions(userId)).toHaveLength(1);
        expect((await readBalance(userId)).subscriptionAmount).toBe(
          PLAN_PRICE_MINOR
        );
        expect(await readTransactions(userId)).toHaveLength(1);
        expect(await readIntents(userId)).toMatchObject([
          { status: "succeeded" },
        ]);
      }
    );

    it("applies two parallel deliveries of one renewal once", async () => {
      // Arrange
      const { userId, externalId, row } = await arrangeRenewal();
      const payload = payPayload({
        userId,
        plan,
        externalId,
        transactionId: 2,
      });

      // Act
      const codes = await Promise.all([
        deliver("pay", payload),
        deliver("pay", payload),
      ]);

      // Assert
      expect(codes).toEqual([0, 0]);
      expect(await readTransactions(userId)).toHaveLength(1);
      const daysLeft = await readDaysLeft(row.id);
      expect(daysLeft).toBeGreaterThan(ONE_MONTH_DAYS.min);
      expect(daysLeft).toBeLessThan(ONE_MONTH_DAYS.max);
    });
  });

  describe("pay and recurrent report one renewal", () => {
    it("recurrent is all or nothing and answers 13 until it succeeds", async () => {
      // Arrange
      const { userId, externalId, row } = await arrangeRenewal();
      const payload = recurrentPayload({
        userId,
        externalId,
        chargedAt: new Date(),
      });
      await failWrites("Transaction", userId);

      // Act
      const failedCode = await deliver("recurrent", payload);
      const rowAfterFailure = await readSubscriptionRow(row.id);
      await allowWrites();
      const retryCode = await deliver("recurrent", payload);

      // Assert
      expect(failedCode).toBe(13);
      expect(rowAfterFailure).toEqual(row);
      expect(retryCode).toBe(0);
      expect(await readTransactions(userId)).toHaveLength(1);
      const daysLeft = await readDaysLeft(row.id);
      expect(daysLeft).toBeGreaterThan(ONE_MONTH_DAYS.min);
      expect(daysLeft).toBeLessThan(ONE_MONTH_DAYS.max);
    });

    it("a pay retried after recurrent applied the charge records it without a second period or refill", async () => {
      // Arrange: pay fails, recurrent gets through, the user spends.
      const { userId, externalId, row } = await arrangeRenewal();
      const chargedAt = new Date(Date.now() - 3 * HOUR_MS);
      const pay = payPayload({
        userId,
        plan,
        externalId,
        transactionId: 3,
        chargedAt,
      });
      await failWrites("PaymentIntent", userId);
      expect(await deliver("pay", pay)).toBe(13);
      await allowWrites();
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, chargedAt })
      );
      const renewed = await readSubscriptionRow(row.id);
      await spendPool(userId);

      // Act
      const code = await deliver("pay", pay);

      // Assert
      expect(code).toBe(0);
      expect((await readBalance(userId)).subscriptionAmount).toBe(LEFT_IN_POOL);
      expect((await readSubscriptionRow(row.id)).currentPeriodEnd).toEqual(
        renewed.currentPeriodEnd
      );
      expect(await readTransactions(userId)).toHaveLength(1);
      expect(await readIntents(userId)).toMatchObject([
        { status: "succeeded", externalTransactionId: "3" },
      ]);
    });

    it("a recurrent delivered hours after pay does not refill the pool", async () => {
      // Arrange
      const { userId, externalId, row } = await arrangeRenewal();
      const chargedAt = new Date(Date.now() - 3 * HOUR_MS);
      await deliver(
        "pay",
        payPayload({
          userId,
          plan,
          externalId,
          transactionId: 4,
          chargedAt,
        })
      );
      const renewed = await readSubscriptionRow(row.id);
      await spendPool(userId);

      // Act
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId, chargedAt })
      );

      // Assert
      expect((await readBalance(userId)).subscriptionAmount).toBe(LEFT_IN_POOL);
      expect((await readSubscriptionRow(row.id)).currentPeriodEnd).toEqual(
        renewed.currentPeriodEnd
      );
    });

    it("applies one period and one refill when both arrive at once", async () => {
      // Arrange
      const { userId, externalId, row } = await arrangeRenewal();
      const chargedAt = new Date();

      // Act
      await Promise.all([
        deliver(
          "pay",
          payPayload({
            userId,
            plan,
            externalId,
            transactionId: 5,
            chargedAt,
          })
        ),
        deliver(
          "recurrent",
          recurrentPayload({ userId, externalId, chargedAt })
        ),
      ]);

      // Assert
      expect(await readTransactions(userId)).toHaveLength(1);
      const daysLeft = await readDaysLeft(row.id);
      expect(daysLeft).toBeGreaterThan(ONE_MONTH_DAYS.min);
      expect(daysLeft).toBeLessThan(ONE_MONTH_DAYS.max);
    });

    it.each(["pay", "recurrent"] as const)(
      "credits the next month's renewal reported first by %s",
      async (first) => {
        // Arrange: the row was last paid a month ago.
        const { userId, externalId, row } = await arrangeRenewal();
        await spendPool(userId);
        const chargedAt = new Date();
        const notifications = {
          pay: () =>
            deliver(
              "pay",
              payPayload({
                userId,
                plan,
                externalId,
                transactionId: 6,
                chargedAt,
              })
            ),
          recurrent: () =>
            deliver(
              "recurrent",
              recurrentPayload({ userId, externalId, chargedAt })
            ),
        };

        // Act
        await notifications[first]();

        // Assert
        expect((await readBalance(userId)).subscriptionAmount).toBe(
          PLAN_PRICE_MINOR
        );
        const daysLeft = await readDaysLeft(row.id);
        expect(daysLeft).toBeGreaterThan(ONE_MONTH_DAYS.min);
        expect(daysLeft).toBeLessThan(ONE_MONTH_DAYS.max);
      }
    );
  });

  describe("a new purchase while an old recurrent is alive", () => {
    it("keeps the old rows with a recurrent as past_due and closes the rest", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const failedRenewal = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        status: "past_due",
        periodEndInDays: -2,
      });
      const longPlan = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        periodEndInDays: 300,
      });
      const externalId = `sc_${randomUUID()}`;

      // Act
      const code = await deliver(
        "pay",
        payPayload({ userId, plan, externalId, transactionId: 7 })
      );

      // Assert
      expect(code).toBe(0);
      expect((await readSubscriptionRow(failedRenewal.id)).status).toBe(
        "past_due"
      );
      expect((await readSubscriptionRow(longPlan.id)).status).toBe("past_due");
      // The old row ends later, and the user still sees the new plan.
      expect(await getSubscriptionSummary({ userId })).toMatchObject({
        status: "active",
        state: "active",
      });
    });

    it("closes a replaced row on the provider's Cancelled notification", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const old = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        status: "past_due",
      });
      await seedSubscriptionRow({ userId, planId: plan.id, boughtDaysAgo: 0 });

      // Act
      const code = await deliver(
        "recurrent",
        recurrentPayload({
          userId,
          externalId: old.externalSubscriptionId as string,
          status: "Cancelled",
        })
      );

      // Assert
      expect(code).toBe(0);
      expect((await readSubscriptionRow(old.id)).status).toBe("cancelled");
    });

    it.each(["past_due", "cancelled"] as const)(
      "credits nothing for a late charge of a replaced %s row, and a refund of it debits nothing",
      async (status) => {
        // Arrange
        const userId = await seedUserWithBalance({
          subscriptionAmount: LEFT_IN_POOL,
        });
        const old = await seedSubscriptionRow({
          userId,
          planId: plan.id,
          status,
        });
        const current = await seedSubscriptionRow({
          userId,
          planId: plan.id,
          boughtDaysAgo: 0,
        });
        stubProvider();

        // Act
        const code = await deliver(
          "pay",
          payPayload({
            userId,
            plan,
            externalId: old.externalSubscriptionId as string,
            transactionId: 8,
          })
        );
        const refundCode = await deliver("refund", {
          AccountId: userId,
          Amount: PLAN_PRICE_MINOR / 100,
          TransactionId: 800,
          PaymentTransactionId: 8,
        });

        // Assert
        expect([code, refundCode]).toEqual([0, 0]);
        expect((await readSubscriptionRow(old.id)).status).toBe(status);
        expect(await readSubscriptionRow(current.id)).toEqual(current);
        expect((await readBalance(userId)).subscriptionAmount).toBe(
          LEFT_IN_POOL
        );
        expect(await readIntents(userId)).toMatchObject([
          { status: "succeeded", metadata: { isNotCredited: true } },
        ]);
      }
    );

    it("gives a closed row what was paid for when there is nothing newer, and stops its recurrent", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const closed = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        status: "cancelled",
        periodEndInDays: -1,
        boughtDaysAgo: 31,
      });
      const externalId = closed.externalSubscriptionId as string;
      const cancelled = stubProvider();

      // Act
      await deliver(
        "pay",
        payPayload({ userId, plan, externalId, transactionId: 9 })
      );

      // Assert
      expect(await readSubscriptionRow(closed.id)).toMatchObject({
        status: "active",
        cancelAtPeriodEnd: true,
      });
      expect((await readBalance(userId)).subscriptionAmount).toBe(
        PLAN_PRICE_MINOR
      );
      expect(cancelled).toEqual([externalId]);
    });

    it("does not let a purchase reported after a newer one replace it", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const newer = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        boughtDaysAgo: 0,
      });
      const externalId = `sc_${randomUUID()}`;

      // Act
      await deliver(
        "pay",
        payPayload({
          userId,
          plan,
          externalId,
          transactionId: 10,
          chargedAt: new Date(Date.now() - DAY_MS),
        })
      );

      // Assert
      expect(await readSubscriptionRow(newer.id)).toEqual(newer);
      const [late] = await db
        .select()
        .from(userSubscription)
        .where(eq(userSubscription.externalSubscriptionId, externalId));
      expect(late.status).toBe("past_due");
    });

    it("declines at check a charge of a closed or replaced recurrent only", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const retrying = await seedSubscriptionRow({
        userId,
        planId: plan.id,
        status: "past_due",
      });
      const check = () =>
        deliver(
          "check",
          payPayload({
            userId,
            plan,
            externalId: retrying.externalSubscriptionId as string,
            transactionId: 11,
          })
        );

      // Act
      const beforePurchase = await check();
      await seedSubscriptionRow({ userId, planId: plan.id, boughtDaysAgo: 0 });
      const afterPurchase = await check();

      // Assert
      expect([beforePurchase, afterPurchase]).toEqual([0, 13]);
    });
  });

  describe("failed payments", () => {
    it.each([
      ["another recurrent", `sc_${randomUUID()}`],
      ["no recurrent", undefined],
    ])(
      "leaves the subscription alone when the failure names %s",
      async (_label, externalId) => {
        // Arrange
        const userId = await seedUserWithBalance();
        const row = await seedSubscriptionRow({ userId, planId: plan.id });

        // Act
        await deliver("fail", {
          AccountId: userId,
          SubscriptionId: externalId,
          Reason: "InsufficientFunds",
          ReasonCode: 5051,
        });

        // Assert
        expect(await readSubscriptionRow(row.id)).toEqual(row);
      }
    );

    it("marks the failed recurrent's row past_due and keeps the paid purchase succeeded", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const externalId = `sc_${randomUUID()}`;
      const sessionId = `ps_${randomUUID().replaceAll("-", "")}`;
      await deliver(
        "pay",
        payPayload({
          userId,
          plan,
          externalId,
          transactionId: 12,
          sessionId,
        })
      );

      // Act
      await deliver("fail", {
        AccountId: userId,
        SubscriptionId: externalId,
        Reason: "InsufficientFunds",
        ReasonCode: 5051,
        Data: JSON.stringify({ sessionId }),
      });

      // Assert
      expect(await readUserSubscriptions(userId)).toMatchObject([
        { status: "past_due" },
      ]);
      expect(await readIntents(userId)).toMatchObject([
        { status: "succeeded" },
      ]);
    });

    it("never lets a notification about one recurrent change another's row", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const row = await seedSubscriptionRow({ userId, planId: plan.id });

      // Act
      await deliver(
        "recurrent",
        recurrentPayload({ userId, externalId: `sc_${randomUUID()}` })
      );

      // Assert
      expect(await readSubscriptionRow(row.id)).toEqual(row);
    });
  });
});
