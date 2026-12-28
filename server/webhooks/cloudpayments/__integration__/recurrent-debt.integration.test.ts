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
import type { CloudPaymentsRecurrentWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { handleRecurrentWebhook } from "@/server/webhooks/cloudpayments/handlers/recurrent";
import {
  closeDatabaseConnection,
  readBalance,
  readTransactions,
  resetMoneyTables,
  seedActiveUserSubscription,
  seedCurrency,
  seedSubscriptionPlan,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

const PLAN_PRICE_MINOR = 99_900;
const DEBT_MINOR = 80_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const arrangeSubscriber = async (): Promise<{
  userId: string;
  externalId: string;
}> => {
  const userId = await seedUserWithBalance({ topupAmount: -DEBT_MINOR });
  const subscriptionId = await seedSubscriptionPlan();
  await db
    .insert(subscriptionPrice)
    .values({ subscriptionId, currencyCode: "RUB", price: PLAN_PRICE_MINOR });
  const externalId = `sc_${randomUUID()}`;
  await seedActiveUserSubscription({
    userId,
    subscriptionId,
    externalSubscriptionId: externalId,
    // The period ended: the first webhook is a real renewal.
    currentPeriodEnd: new Date(Date.now() - DAY_MS),
  });

  return { userId, externalId };
};

const recurrentPayload = (
  userId: string,
  externalId: string
): CloudPaymentsRecurrentWebhook =>
  ({
    Id: externalId,
    AccountId: userId,
    Amount: PLAN_PRICE_MINOR / 100,
    Status: "Active",
    SuccessfulTransactionsNumber: 1,
  }) as unknown as CloudPaymentsRecurrentWebhook;

describe("two Active webhooks for one charge while the account is in debt", () => {
  beforeEach(async () => {
    await db.delete(subscriptionPrice);
    await resetMoneyTables();
    await seedCurrency();
    vi.spyOn(console, "log").mockReturnValue(undefined);
  });

  // Prices reference the currency, which other suites delete.
  afterEach(async () => {
    await db.delete(subscriptionPrice);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("repays the debt once and the second webhook does not refill the pool", async () => {
    // Arrange
    const { userId, externalId } = await arrangeSubscriber();

    // Act
    await handleRecurrentWebhook(recurrentPayload(userId, externalId));
    await handleRecurrentWebhook(recurrentPayload(userId, externalId));

    // Assert
    const balanceAfter = await readBalance(userId);
    expect(balanceAfter.topupAmount).toBe(0);
    expect(balanceAfter.subscriptionAmount).toBe(PLAN_PRICE_MINOR - DEBT_MINOR);
    const rows = await readTransactions(userId);
    expect(rows.map((row) => row.type).sort()).toEqual([
      "debt_repayment",
      "subscription_renewal",
    ]);
    const [subscriptionRow] = await db
      .select()
      .from(userSubscription)
      .where(eq(userSubscription.userId, userId));
    expect(subscriptionRow.status).toBe("active");
  });
});
