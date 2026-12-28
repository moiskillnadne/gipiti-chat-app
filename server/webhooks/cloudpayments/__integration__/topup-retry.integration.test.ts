import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { getPaymentIntentStatus } from "@/server/modules/payments/get-payment-intent-status";
import {
  closeDatabaseConnection,
  readBalance,
  readPaymentIntent,
  readTransactions,
  resetMoneyTables,
  seedCurrency,
  seedPaymentIntent,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import { deliver } from "@/tests/integration/subscription-scenarios";

const TOPUP_MINOR = 100_000;

describe("a second attempt in the widget after a declined top-up", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("is accepted, credited once and ends in success", async () => {
    // Arrange: the first card was declined.
    const userId = await seedUserWithBalance();
    const intent = await seedPaymentIntent({
      userId,
      kind: "topup",
      amount: TOPUP_MINOR,
    });
    const payload = {
      AccountId: userId,
      Amount: TOPUP_MINOR / 100,
      Currency: "RUB",
      TransactionId: 1,
      Data: JSON.stringify({ kind: "topup", sessionId: intent.sessionId }),
    };
    const failure = { ...payload, Reason: "Declined", ReasonCode: 5005 };
    await deliver("fail", failure);
    expect((await readPaymentIntent(intent.id)).status).toBe("failed");

    // Act: the second attempt, its pay twice at once, then a late fail.
    const checkCode = await deliver("check", payload);
    const payCodes = await Promise.all([
      deliver("pay", payload),
      deliver("pay", payload),
    ]);
    await deliver("fail", failure);

    // Assert
    expect(checkCode).toBe(0);
    expect(payCodes).toEqual([0, 0]);
    expect((await readBalance(userId)).topupAmount).toBe(TOPUP_MINOR);
    expect(await readTransactions(userId)).toHaveLength(1);
    expect(
      await getPaymentIntentStatus({ userId, intentId: intent.id })
    ).toMatchObject({ status: "succeeded", failureCode: null });
  });

  it("is refused once the intent has expired", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const intent = await seedPaymentIntent({
      userId,
      kind: "topup",
      amount: TOPUP_MINOR,
      status: "failed",
      expiresAt: new Date(Date.now() - 1000),
    });

    // Act
    const code = await deliver("check", {
      AccountId: userId,
      Amount: TOPUP_MINOR / 100,
      Currency: "RUB",
      Data: JSON.stringify({ kind: "topup", sessionId: intent.sessionId }),
    });

    // Assert
    expect(code).toBe(13);
  });
});
