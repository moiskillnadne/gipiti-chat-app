import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { chargedMinorOf } from "@/server/modules/billing/payment-history";
import {
  buildNetCardPaymentsQuery,
  sumNetCardPaymentsMinor,
} from "@/server/modules/billing/queries/sum-net-card-payments";
import { explainWithOnlyIndex } from "@/tests/integration/explain-with-only-index";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import { seedTransaction, seedUserInCurrency } from "./seed-billing-data";

const AT = "2026-03-01 10:00:00";

const seedTopup = (userId: string, amount: number, currencyCode = "RUB") =>
  seedTransaction({
    userId,
    createdAt: AT,
    type: "topup_purchase",
    pool: "topup",
    amount,
    currencyCode,
    referenceType: "payment_intent",
    referenceId: randomUUID(),
  });

/** What the CloudPayments handlers write: the plan's code in the metadata. */
const seedSubscriptionCharge = (
  userId: string,
  type: "subscription_purchase" | "subscription_renewal",
  priceMinor: number
) =>
  seedTransaction({
    userId,
    createdAt: AT,
    type,
    pool: "subscription",
    amount: priceMinor,
    subscriptionBalanceAfter: priceMinor,
    metadata: { subscriptionCode: "plus" },
  });

const seedRefund = (userId: string, refundedAmount: number) =>
  seedTransaction({
    userId,
    createdAt: AT,
    type: "refund",
    amount: -refundedAmount,
    metadata: { refundedAmount },
  });

describe("sumNetCardPaymentsMinor", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("is zero for an account with no payments", async () => {
    // Arrange
    const userId = await seedUserWithBalance();

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(0);
  });

  it("adds a purchase, a renewal and a top-up", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedSubscriptionCharge(userId, "subscription_purchase", 29_900);
    await seedSubscriptionCharge(userId, "subscription_renewal", 29_900);
    await seedTopup(userId, 10_000);

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(69_800);
  });

  it("counts a subscription row by its pool after the reset, not by its delta, like chargedMinorOf", async () => {
    // Arrange: a renewal over a pool that still held 5 000, so the delta differs
    const userId = await seedUserWithBalance();
    await seedTransaction({
      userId,
      createdAt: AT,
      type: "subscription_renewal",
      pool: "subscription",
      amount: 24_900,
      subscriptionBalanceAfter: 29_900,
      metadata: { subscriptionCode: "plus" },
    });

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(
      chargedMinorOf({
        type: "subscription_renewal",
        amount: 24_900,
        subscriptionBalanceAfter: 29_900,
      })
    );
  });

  it("ignores the zero renewal of an ended subscription and a tester's card-less renewal", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTransaction({
      userId,
      createdAt: AT,
      type: "subscription_renewal",
      pool: "subscription",
      amount: 0,
      subscriptionBalanceAfter: 0,
    });
    // The cron's renewal at the plan price carries no subscription code.
    await seedTransaction({
      userId,
      createdAt: AT,
      type: "subscription_renewal",
      pool: "subscription",
      amount: 29_900,
      subscriptionBalanceAfter: 29_900,
    });

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(0);
  });

  it("ignores bonuses and a top-up row that no payment intent made", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTransaction({
      userId,
      createdAt: AT,
      type: "topup_purchase",
      pool: "topup",
      amount: 50_000,
    });
    await seedTransaction({
      userId,
      createdAt: AT,
      type: "usage_debit",
      pool: "topup",
      amount: -50_000,
    });

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(0);
  });

  it("subtracts a refund", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTopup(userId, 60_000);
    await seedRefund(userId, 20_000);

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(40_000);
  });

  it("floors at zero when refunds exceed the charges", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTopup(userId, 1000);
    await seedRefund(userId, 5000);

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(0);
  });

  it("ignores rows of another currency and of other users", async () => {
    // Arrange
    await seedCurrency("USD");
    const userId = await seedUserInCurrency({ currencyCode: "USD" });
    const otherUserId = await seedUserWithBalance();
    await seedTopup(userId, 90_000, "USD");
    await seedTopup(otherUserId, 90_000);

    // Act
    const paid = await sumNetCardPaymentsMinor(userId);

    // Assert
    expect(paid).toBe(0);
  });

  it("reads the partial index transaction_user_payment_idx", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTopup(userId, 1000);
    const { sql: queryText, params } =
      buildNetCardPaymentsQuery(userId).toSQL();

    // Act
    const plan = await explainWithOnlyIndex(
      "transaction_user_payment_idx",
      queryText,
      params
    );

    // Assert
    expect(plan).toContain("transaction_user_payment_idx");
    expect(plan).not.toContain("Seq Scan");
  });
});
