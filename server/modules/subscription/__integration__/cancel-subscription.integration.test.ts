import { randomUUID } from "node:crypto";

import { eq, like } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import {
  subscription,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";
import type { CloudPaymentsRecurrentWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { cancelSubscription } from "@/server/modules/subscription/cancel-subscription";
import { getSubscriptionSummary } from "@/server/modules/subscription/get-subscription-summary";
import { handleRecurrentWebhook } from "@/server/webhooks/cloudpayments/handlers/recurrent";
import {
  closeDatabaseConnection,
  readBalance,
  readUserSubscriptions,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

const DAY_MS = 86_400_000;
const SUBSCRIPTION_POOL_MINOR = 40_000;
const TOPUP_POOL_MINOR = 15_000;

const seededPlanIds: string[] = [];

const seedPlan = async (): Promise<string> => {
  const [plan] = await db
    .insert(subscription)
    .values({ code: `cancel_${randomUUID()}`, billingPeriod: "monthly" })
    .returning({ id: subscription.id });
  seededPlanIds.push(plan.id);

  return plan.id;
};

const seedUserSubscription = async ({
  userId,
  status,
  periodEndInDays,
}: {
  userId: string;
  status: "active" | "past_due";
  periodEndInDays: number;
}): Promise<UserSubscription> => {
  const periodEnd = new Date(Date.now() + periodEndInDays * DAY_MS);
  const [row] = await db
    .insert(userSubscription)
    .values({
      userId,
      subscriptionId: await seedPlan(),
      currencyCode: "RUB",
      status,
      currentPeriodStart: new Date(periodEnd.getTime() - 30 * DAY_MS),
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
      externalSubscriptionId: `sc_${randomUUID()}`,
    })
    .returning();

  return row;
};

const seedSubscriber = (): Promise<string> =>
  seedUserWithBalance({
    subscriptionAmount: SUBSCRIPTION_POOL_MINOR,
    topupAmount: TOPUP_POOL_MINOR,
  });

/**
 * CloudPayments over `fetch`: both calls succeed and the status is Cancelled.
 * `onCancel` runs while the cancel call is in flight.
 */
const stubProvider = (onCancel?: () => Promise<unknown>) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input).endsWith("/subscriptions/cancel")) {
      await onCancel?.();
      return Response.json({ Success: true, Model: null, Message: null });
    }

    return Response.json({
      Success: true,
      Model: { Status: "Cancelled" },
      Message: null,
    });
  });

const readSubscriptionRow = async (id: string): Promise<UserSubscription> => {
  const [row] = await db
    .select()
    .from(userSubscription)
    .where(eq(userSubscription.id, id));

  return row;
};

describe("cancelling a subscription against a real database", () => {
  // A killed run leaves its plans behind.
  beforeAll(async () => {
    await db.delete(subscription).where(like(subscription.code, "cancel_%"));
  });

  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await resetMoneyTables();
    for (const planId of seededPlanIds.splice(0)) {
      await db.delete(subscription).where(eq(subscription.id, planId));
    }
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("closes a past-due subscription after its period and empties only the subscription pool", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const row = await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: -3,
    });
    stubProvider();

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(result).toMatchObject({ kind: "cancelled", outcome: "closed" });
    expect((await readSubscriptionRow(row.id)).status).toBe("cancelled");
    const balance = await readBalance(userId);
    expect(balance.subscriptionAmount).toBe(0);
    expect(balance.topupAmount).toBe(TOPUP_POOL_MINOR);
    const summary = await getSubscriptionSummary({ userId, now: new Date() });
    expect(summary?.state).toBe("none");
  });

  it("schedules a past-due subscription whose period is still running", async () => {
    // Arrange
    const userId = await seedSubscriber();
    await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: 3,
    });
    stubProvider();

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(result).toMatchObject({ kind: "cancelled", outcome: "scheduled" });
    const summary = await getSubscriptionSummary({ userId, now: new Date() });
    expect(summary?.state).toBe("cancelled");
    expect((await readBalance(userId)).subscriptionAmount).toBe(
      SUBSCRIPTION_POOL_MINOR
    );
  });

  it("stops both recurrents, closes the old past-due row and schedules the active one", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const oldRow = await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: -40,
    });
    const activeRow = await seedUserSubscription({
      userId,
      status: "active",
      periodEndInDays: 10,
    });
    const fetchSpy = stubProvider();

    // Act
    await cancelSubscription({ userId });

    // Assert
    expect(await readSubscriptionRow(activeRow.id)).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
    });
    expect(await readSubscriptionRow(oldRow.id)).toMatchObject({
      status: "cancelled",
      cancelAtPeriodEnd: true,
    });
    const requestBodies = fetchSpy.mock.calls.map(([, init]) =>
      String(init?.body)
    );
    for (const row of [activeRow, oldRow]) {
      expect(requestBodies).toContain(
        JSON.stringify({ Id: row.externalSubscriptionId })
      );
    }
    expect((await readBalance(userId)).subscriptionAmount).toBe(
      SUBSCRIPTION_POOL_MINOR
    );
  });

  it("changes nothing locally when the old recurrent cannot be stopped", async () => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    const userId = await seedSubscriber();
    const oldRow = await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: -40,
    });
    const activeRow = await seedUserSubscription({
      userId,
      status: "active",
      periodEndInDays: 10,
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) =>
      Promise.resolve(
        Response.json({
          Success: true,
          Model: {
            Status: String(init?.body).includes(
              String(oldRow.externalSubscriptionId)
            )
              ? "PastDue"
              : "Cancelled",
          },
          Message: null,
        })
      )
    );

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(result).toEqual({ kind: "provider_not_confirmed" });
    expect(await readSubscriptionRow(oldRow.id)).toEqual(oldRow);
    expect(await readSubscriptionRow(activeRow.id)).toEqual(activeRow);
  });

  it("still closes the row when the Cancelled webhook arrives first", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const row = await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: -3,
    });
    let statusAfterWebhook: string | undefined;
    stubProvider(async () => {
      await handleRecurrentWebhook({
        Id: row.externalSubscriptionId,
        AccountId: userId,
        Status: "Cancelled",
      } as unknown as CloudPaymentsRecurrentWebhook);
      statusAfterWebhook = (await readSubscriptionRow(row.id)).status;
    });

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(statusAfterWebhook).toBe("active");
    expect(result).toMatchObject({ outcome: "closed" });
    expect((await readSubscriptionRow(row.id)).status).toBe("cancelled");
    expect((await readBalance(userId)).subscriptionAmount).toBe(0);
  });

  it("closes an old past-due row that its Cancelled webhook made active meanwhile", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const oldRow = await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: -40,
    });
    const mainRow = await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: 3,
    });
    stubProvider(() =>
      handleRecurrentWebhook({
        Id: oldRow.externalSubscriptionId,
        AccountId: userId,
        Status: "Cancelled",
      } as unknown as CloudPaymentsRecurrentWebhook)
    );

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(result).toMatchObject({ kind: "cancelled", outcome: "scheduled" });
    expect((await readSubscriptionRow(oldRow.id)).status).toBe("cancelled");
    expect(await readSubscriptionRow(mainRow.id)).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
    });
  });

  it("does not close a period that a retry charge extended meanwhile", async () => {
    // Arrange
    const userId = await seedSubscriber();
    const row = await seedUserSubscription({
      userId,
      status: "past_due",
      periodEndInDays: -3,
    });
    const extendedEnd = new Date(Date.now() + 30 * DAY_MS);
    stubProvider(() =>
      db
        .update(userSubscription)
        .set({ status: "active", currentPeriodEnd: extendedEnd })
        .where(eq(userSubscription.id, row.id))
    );

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(result).toMatchObject({ outcome: "scheduled" });
    const [rowAfter] = await readUserSubscriptions(userId);
    expect(rowAfter).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: extendedEnd,
    });
    expect((await readBalance(userId)).subscriptionAmount).toBe(
      SUBSCRIPTION_POOL_MINOR
    );
  });
});
