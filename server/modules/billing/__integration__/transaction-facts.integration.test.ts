/**
 * What the transaction list says a row was, over rows made by their real
 * writers: the pool reset, the end of a subscription, a refund and a debt
 * repayment.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { toTransactionDto } from "@/server/api/v1/_mappers/billing";
import { db } from "@/server/db/connection";
import { paymentIntent } from "@/server/db/schema";
import {
  creditTopupForIntent,
  resetSubscriptionPool,
} from "@/server/modules/billing/balance";
import { listTransactions } from "@/server/modules/billing/list-transactions";
import { applyPaymentRefund } from "@/server/modules/billing/refund";
import { assignFreePlan } from "@/server/modules/subscription/subscription-init";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
  TEST_CURRENCY_CODE,
} from "@/tests/integration/helpers";

const money = (amountMinor: number) => ({
  amountMinor,
  currencyCode: TEST_CURRENCY_CODE,
});

/** The list as the endpoint answers it, newest first. */
const listDtos = async (userId: string) => {
  const { transactions } = await listTransactions({
    userId,
    limit: 20,
    after: null,
  });

  return transactions.map((row) => toTransactionDto(row, (key) => key));
};

describe("what a listed transaction was", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("tells a paid renewal, its charge and what burned", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ subscriptionAmount: 10_000 });

    // Act
    await resetSubscriptionPool({
      userId,
      amount: 49_000,
      referenceId: "payment-1",
      metadata: { subscriptionCode: "basic_monthly" },
    });

    // Assert
    const [renewal] = await listDtos(userId);
    expect(renewal).toMatchObject({
      amount: money(39_000),
      isSubscriptionEnd: false,
      chargedAmount: money(49_000),
      burnedAmount: money(10_000),
    });
  });

  it("does not charge a card for a tester's renewal", async () => {
    // Arrange
    const userId = await seedUserWithBalance();

    // Act
    await resetSubscriptionPool({
      userId,
      amount: 49_000,
      referenceId: randomUUID(),
    });

    // Assert
    const [renewal] = await listDtos(userId);
    expect(renewal).toMatchObject({
      isSubscriptionEnd: false,
      chargedAmount: null,
      burnedAmount: null,
    });
  });

  it.each([52_880, 0])(
    "tells the end of a subscription with %i in the pool",
    async (subscriptionAmount) => {
      // Arrange
      const userId = await seedUserWithBalance({ subscriptionAmount });

      // Act
      await assignFreePlan(userId);

      // Assert
      const [end] = await listDtos(userId);
      expect(end).toMatchObject({
        type: "subscription_renewal",
        isSubscriptionEnd: true,
        chargedAmount: null,
        burnedAmount: subscriptionAmount > 0 ? money(subscriptionAmount) : null,
      });
    }
  );

  it("tells what a repayment moved to the API debt", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ topupAmount: -23_000 });

    // Act
    await resetSubscriptionPool({
      userId,
      amount: 49_000,
      referenceId: "payment-2",
      metadata: { subscriptionCode: "basic_monthly" },
    });

    // Assert
    const [repayment, renewal] = await listDtos(userId);
    expect(repayment).toMatchObject({
      type: "debt_repayment",
      amount: money(0),
      repaidAmount: money(23_000),
    });
    expect(renewal.chargedAmount).toEqual(money(49_000));
  });

  it("tells what a refund returned to the card", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const [intent] = await db
      .insert(paymentIntent)
      .values({
        userId,
        sessionId: `tu_${randomUUID()}`,
        kind: "topup",
        amount: 100_000,
        currencyCode: TEST_CURRENCY_CODE,
        expiresAt: new Date(Date.now() + 60_000),
      })
      .returning();
    await creditTopupForIntent({ intent, externalTransactionId: "paid-1" });

    // Act
    await applyPaymentRefund({
      intent,
      paymentTransactionId: "paid-1",
      refundTransactionId: "refund-1",
      refundAmount: 100_000,
    });

    // Assert
    const [refund, topup] = await listDtos(userId);
    expect(refund).toMatchObject({
      type: "refund",
      amount: money(-100_000),
      refundedAmount: money(100_000),
    });
    expect(topup.chargedAmount).toEqual(money(100_000));
  });
});
