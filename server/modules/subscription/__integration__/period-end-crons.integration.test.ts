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
import { subscriptionPrice, user } from "@/server/db/schema";
import { cancelSubscription } from "@/server/modules/subscription/cancel-subscription";
import { closeCancelledSubscriptions } from "@/server/modules/subscription/close-cancelled-subscriptions";
import { closeSupersededSubscriptions } from "@/server/modules/subscription/close-superseded-subscriptions";
import { processEndedPeriods } from "@/server/modules/subscription/process-ended-periods";
import {
  closeDatabaseConnection,
  readBalance,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import {
  allowWrites,
  failWrites,
  PLAN_PRICE_MINOR,
  readSubscriptionRow,
  type SeededPlan,
  seedPricedPlan,
  seedSubscriptionRow,
  stubProvider,
} from "@/tests/integration/subscription-scenarios";

const POOL_MINOR = 40_000;

let plan: SeededPlan;

const seedSubscriber = (): Promise<string> =>
  seedUserWithBalance({ subscriptionAmount: POOL_MINOR });

const seedEnded = async (cancelAtPeriodEnd: boolean) => {
  const userId = await seedSubscriber();
  const row = await seedSubscriptionRow({
    userId,
    planId: plan.id,
    externalId: cancelAtPeriodEnd ? undefined : null,
    periodEndInDays: -1,
    cancelAtPeriodEnd,
  });

  return { userId, row };
};

describe("period-end crons against a real database", () => {
  beforeEach(async () => {
    await db.delete(subscriptionPrice);
    await resetMoneyTables();
    await seedCurrency();
    plan = await seedPricedPlan();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(async () => {
    await allowWrites();
    await db.delete(subscriptionPrice);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("keeps a failed expiry selectable, does the others and retries it next run", async () => {
    // Arrange
    const failing = await seedEnded(false);
    const other = await seedEnded(false);
    await failWrites("Transaction", failing.userId);

    // Act
    const firstRun = await processEndedPeriods();
    const failingRow = await readSubscriptionRow(failing.row.id);
    await allowWrites();
    const secondRun = await processEndedPeriods();

    // Assert
    expect(firstRun).toMatchObject({ expired: 1, failedCount: 1 });
    expect(failingRow.status).toBe("active");
    expect(secondRun).toMatchObject({ expired: 1, failedCount: 0 });
    expect((await readSubscriptionRow(failing.row.id)).status).toBe("expired");
    expect((await readSubscriptionRow(other.row.id)).status).toBe("expired");
    expect((await readBalance(failing.userId)).subscriptionAmount).toBe(0);
  });

  it("does not move a tester's period without its refill", async () => {
    // Arrange
    const { userId, row } = await seedEnded(false);
    await db.update(user).set({ isTester: true });
    await failWrites("Transaction", userId);

    // Act
    const firstRun = await processEndedPeriods();
    const rowAfterFailure = await readSubscriptionRow(row.id);
    await allowWrites();
    const secondRun = await processEndedPeriods();

    // Assert
    expect(firstRun).toMatchObject({ renewed: 0, failedCount: 1 });
    expect(rowAfterFailure).toEqual(row);
    expect(secondRun).toMatchObject({ renewed: 1, balancesReset: 1 });
    expect((await readBalance(userId)).subscriptionAmount).toBe(
      PLAN_PRICE_MINOR
    );
  });

  it("closes the other cancelled rows when one fails, and that one next run", async () => {
    // Arrange
    const failing = await seedEnded(true);
    const other = await seedEnded(true);
    await failWrites("Transaction", failing.userId);

    // Act
    const firstRun = await closeCancelledSubscriptions();
    const failingRow = await readSubscriptionRow(failing.row.id);
    await allowWrites();
    const secondRun = await closeCancelledSubscriptions();

    // Assert
    expect(firstRun).toEqual({ cleaned: 1, failedCount: 1 });
    expect(failingRow.status).toBe("active");
    expect(secondRun).toEqual({ cleaned: 1, failedCount: 0 });
    expect((await readSubscriptionRow(other.row.id)).status).toBe("cancelled");
    expect((await readBalance(failing.userId)).subscriptionAmount).toBe(0);
  });

  it("closes a replaced row only once its recurrent is stopped", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const old = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      status: "past_due",
    });
    const current = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      boughtDaysAgo: 0,
    });
    const externalId = old.externalSubscriptionId as string;
    const failing = new Set([externalId]);
    const cancelled = stubProvider(failing);

    // Act
    const firstRun = await closeSupersededSubscriptions();
    const oldAfterFailure = await readSubscriptionRow(old.id);
    failing.clear();
    const secondRun = await closeSupersededSubscriptions();

    // Assert
    expect(firstRun).toMatchObject({ closed: 0, failedCount: 1 });
    expect(oldAfterFailure.status).toBe("past_due");
    expect(secondRun).toMatchObject({ closed: 1, failedCount: 0 });
    expect(cancelled).toEqual([externalId]);
    expect((await readSubscriptionRow(old.id)).status).toBe("cancelled");
    expect(await readSubscriptionRow(current.id)).toEqual(current);
    expect((await readBalance(userId)).subscriptionAmount).toBe(POOL_MINOR);
  });

  it("leaves a past_due row with nothing newer to the provider's retries", async () => {
    // Arrange
    const userId = await seedSubscriber();
    await seedSubscriptionRow({ userId, planId: plan.id, status: "past_due" });
    const cancelled = stubProvider();

    // Act
    const result = await closeSupersededSubscriptions();

    // Assert
    expect(result).toMatchObject({ closed: 0, failedCount: 0 });
    expect(cancelled).toEqual([]);
  });

  it("leaves the rows it has no time for to the next run", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const old = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      status: "past_due",
    });
    await seedSubscriptionRow({ userId, planId: plan.id, boughtDaysAgo: 0 });
    const cancelled = stubProvider();

    // Act
    const result = await closeSupersededSubscriptions({ timeBudgetMs: 1000 });

    // Assert
    expect(result).toEqual({ closed: 0, failedCount: 0, deferredCount: 1 });
    expect(cancelled).toEqual([]);
    expect((await readSubscriptionRow(old.id)).status).toBe("past_due");
  });

  it("a user's cancel stops the replaced recurrent and the new one", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const old = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      status: "past_due",
    });
    const current = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      boughtDaysAgo: 0,
    });
    const cancelled = stubProvider();

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(result).toMatchObject({ kind: "cancelled" });
    expect(cancelled.sort()).toEqual(
      [old.externalSubscriptionId, current.externalSubscriptionId].sort()
    );
    expect((await readSubscriptionRow(old.id)).status).toBe("cancelled");
  });

  it("reports a cancel as failed and keeps the ended row when the downgrade fails", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const row = await seedSubscriptionRow({
      userId,
      planId: plan.id,
      status: "past_due",
      periodEndInDays: -1,
    });
    stubProvider();
    await failWrites("Transaction", userId);

    // Act
    const failed = await cancelSubscription({ userId });
    const rowAfterFailure = await readSubscriptionRow(row.id);
    await allowWrites();
    const retried = await cancelSubscription({ userId });

    // Assert
    expect(failed).toEqual({ kind: "failed" });
    expect(rowAfterFailure.status).toBe("past_due");
    expect(retried).toMatchObject({ outcome: "closed" });
    expect((await readBalance(userId)).subscriptionAmount).toBe(0);
  });
});
