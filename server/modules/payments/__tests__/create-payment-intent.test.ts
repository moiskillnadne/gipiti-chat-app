import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PaymentIntent, Subscription, User } from "@/server/db/schema";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { checkIntentEligibility } from "@/server/modules/payments/check-intent-eligibility";
import { createPaymentIntent } from "@/server/modules/payments/create-payment-intent";
import { findIntentByKey } from "@/server/modules/payments/queries/find-intent-by-key";
import { insertPaymentIntent } from "@/server/modules/payments/queries/insert-payment-intent";
import { listKeyedIntentTimes } from "@/server/modules/payments/queries/list-keyed-intent-times";
import { lockPaymentIntentsOfUser } from "@/server/modules/payments/queries/lock-payment-intents-of-user";
import type { PaymentIntentWithPlan } from "@/server/modules/payments/queries/payment-intent-with-plan";
import { holdsSubscription } from "@/server/modules/subscription/holds-subscription";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

const { transactionHandle, transactionMock } = vi.hoisted(() => {
  const handle = { name: "transaction-handle" };

  return {
    transactionHandle: handle,
    transactionMock: vi.fn(
      async (callback: (tx: unknown) => Promise<unknown>) =>
        await callback(handle)
    ),
  };
});

vi.mock("@/server/db/connection", () => ({
  db: { transaction: transactionMock },
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn(),
}));
vi.mock("@/server/modules/payments/check-intent-eligibility", () => ({
  checkIntentEligibility: vi.fn(),
}));
vi.mock("@/server/modules/subscription/holds-subscription", () => ({
  holdsSubscription: vi.fn(),
}));
vi.mock("@/server/modules/payments/queries/find-intent-by-key", () => ({
  findIntentByKey: vi.fn(),
}));
vi.mock("@/server/modules/payments/queries/insert-payment-intent", () => ({
  insertPaymentIntent: vi.fn(),
}));
vi.mock("@/server/modules/payments/queries/list-keyed-intent-times", () => ({
  listKeyedIntentTimes: vi.fn(),
}));
vi.mock(
  "@/server/modules/payments/queries/lock-payment-intents-of-user",
  () => ({ lockPaymentIntentsOfUser: vi.fn() })
);
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));

const TOPUP_SESSION_PATTERN = /^tu_[0-9a-f]{56}$/;
const SUBSCRIPTION_SESSION_PATTERN = /^ps_/;
const NOW = new Date("2026-03-04T05:00:00.000Z");
const USER_ID = "user-1";
const KEY = "0123456789abcdef0123";
const TOPUP_REQUEST = { kind: "topup", amountMinor: 75_000 } as const;
const TOPUP_ELIGIBLE = {
  status: "eligible",
  kind: "topup",
  amountMinor: 75_000,
  currencyCode: "RUB",
} as const;
const HOUR_MS = 60 * 60 * 1000;
const MAX_KEYED = 20;

const intentRow = (overrides: Partial<PaymentIntent> = {}): PaymentIntent => ({
  id: "intent-1",
  sessionId: "tu_abc",
  userId: USER_ID,
  kind: "topup",
  subscriptionId: null,
  currencyCode: "RUB",
  amount: 75_000,
  status: "pending",
  externalTransactionId: null,
  externalSubscriptionId: null,
  failureReason: null,
  idempotencyKey: KEY,
  metadata: null,
  expiresAt: new Date(NOW.getTime() + 20 * 60 * 1000),
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
});

const withPlan = (
  intent: PaymentIntent,
  plan: PaymentIntentWithPlan["plan"] = null
): PaymentIntentWithPlan => ({ intent, plan });

const run = (
  overrides: Partial<Parameters<typeof createPaymentIntent>[0]> = {}
) =>
  createPaymentIntent({
    userId: USER_ID,
    idempotencyKey: KEY,
    request: TOPUP_REQUEST,
    isTopupEnabled: true,
    ...overrides,
  });

class FakeUniqueViolation extends Error {
  code = "23505";
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  transactionMock.mockImplementation(
    async (callback: (handle: unknown) => Promise<unknown>) =>
      await callback(transactionHandle)
  );
  vi.mocked(getUserById).mockResolvedValue({
    id: USER_ID,
    email: "user@example.test",
    isTester: false,
  } as User);
  vi.mocked(getMinorUnits).mockResolvedValue(2);
  vi.mocked(findIntentByKey).mockResolvedValue(null);
  vi.mocked(checkIntentEligibility).mockResolvedValue(TOPUP_ELIGIBLE);
  vi.mocked(listKeyedIntentTimes).mockResolvedValue([]);
  vi.mocked(insertPaymentIntent).mockResolvedValue(intentRow());
});

describe("createPaymentIntent", () => {
  it("inserts a pending intent for 30 minutes under the user's lock", async () => {
    // Act
    const result = await run();

    // Assert
    expect(result).toMatchObject({
      status: "ready",
      isReplay: false,
      view: { email: "user@example.test", minorUnits: 2 },
    });
    expect(lockPaymentIntentsOfUser).toHaveBeenCalledExactlyOnceWith(
      { userId: USER_ID },
      transactionHandle
    );
    expect(insertPaymentIntent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        userId: USER_ID,
        kind: "topup",
        subscriptionId: null,
        amountMinor: 75_000,
        currencyCode: "RUB",
        idempotencyKey: KEY,
        expiresAt: new Date(NOW.getTime() + 30 * 60 * 1000),
      }),
      transactionHandle
    );
    expect(vi.mocked(insertPaymentIntent).mock.calls[0][0].sessionId).toMatch(
      TOPUP_SESSION_PATTERN
    );
  });

  it("takes the amount of a subscription from the catalog price and records its plan", async () => {
    // Arrange
    const plan = {
      id: "plan-1",
      code: "basic_monthly",
      displayName: "Standard",
      billingPeriod: "monthly",
      billingPeriodCount: 1,
    } as Subscription;
    vi.mocked(checkIntentEligibility).mockResolvedValue({
      status: "eligible",
      kind: "subscription",
      plan,
      amountMinor: 99_900,
      currencyCode: "RUB",
    });
    vi.mocked(insertPaymentIntent).mockResolvedValue(
      intentRow({
        kind: "subscription",
        subscriptionId: "plan-1",
        amount: 99_900,
      })
    );

    // Act
    const result = await run({
      request: { kind: "subscription", planCode: "basic_monthly" },
    });

    // Assert
    expect(result).toMatchObject({
      status: "ready",
      view: { plan: { code: "basic_monthly", displayName: "Standard" } },
    });
    expect(insertPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "subscription",
        subscriptionId: "plan-1",
        amountMinor: 99_900,
        metadata: {
          subscriptionCode: "basic_monthly",
          billingPeriod: "1 monthly",
        },
      }),
      transactionHandle
    );
    expect(vi.mocked(insertPaymentIntent).mock.calls[0][0].sessionId).toMatch(
      SUBSCRIPTION_SESSION_PATTERN
    );
  });

  it("answers a replay before eligibility and before the limit", async () => {
    // Arrange
    vi.mocked(findIntentByKey).mockResolvedValue(withPlan(intentRow()));

    // Act
    const result = await run();

    // Assert
    expect(result).toMatchObject({
      status: "ready",
      isReplay: true,
      view: { intent: { id: "intent-1" }, email: "user@example.test" },
    });
    expect(checkIntentEligibility).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
    expect(insertPaymentIntent).not.toHaveBeenCalled();
  });

  it("answers a subscription replay with already_subscribed once the account holds a subscription", async () => {
    // Arrange
    vi.mocked(findIntentByKey).mockResolvedValue(
      withPlan(intentRow({ kind: "subscription", subscriptionId: "plan-1" }), {
        code: "basic_monthly",
        displayName: null,
        billingPeriod: "monthly",
        billingPeriodCount: 1,
      })
    );
    vi.mocked(holdsSubscription).mockResolvedValue(true);

    // Act
    const result = await run({
      request: { kind: "subscription", planCode: "basic_monthly" },
    });

    // Assert
    expect(result).toEqual({ status: "already_subscribed" });
    expect(holdsSubscription).toHaveBeenCalledWith(USER_ID);
  });

  it("does not re-check the account for a top-up replay", async () => {
    // Arrange
    vi.mocked(findIntentByKey).mockResolvedValue(withPlan(intentRow()));

    // Act
    const result = await run();

    // Assert
    expect(result).toMatchObject({ status: "ready", isReplay: true });
    expect(holdsSubscription).not.toHaveBeenCalled();
  });

  it("calls a replay after the 120-second window spent", async () => {
    // Arrange
    vi.mocked(findIntentByKey).mockResolvedValue(
      withPlan(intentRow({ createdAt: new Date(NOW.getTime() - 121 * 1000) }))
    );

    // Act
    const result = await run();

    // Assert
    expect(result).toEqual({ status: "idempotency_key_spent" });
  });

  it("refuses a key reused for another body, even when the user is no longer eligible", async () => {
    // Arrange
    vi.mocked(findIntentByKey).mockResolvedValue(withPlan(intentRow()));

    // Act
    const result = await run({
      request: { kind: "topup", amountMinor: 50_000 },
    });

    // Assert
    expect(result).toEqual({ status: "idempotency_key_mismatch" });
    expect(checkIntentEligibility).not.toHaveBeenCalled();
  });

  it.each([
    ["paid", { status: "succeeded" as const }],
    ["failed", { status: "failed" as const }],
    ["expired", { expiresAt: new Date(NOW.getTime() - 1) }],
  ])("refuses to hand back a %s intent", async (_name, overrides) => {
    // Arrange
    vi.mocked(findIntentByKey).mockResolvedValue(
      withPlan(intentRow(overrides))
    );

    // Act
    const result = await run();

    // Assert
    expect(result).toEqual({ status: "idempotency_key_spent" });
  });

  it.each([
    ["invalid_plan"],
    ["already_subscribed"],
    ["topup_unavailable"],
    ["subscription_required"],
  ] as const)(
    "returns the refusal %s without opening a transaction",
    async (status) => {
      // Arrange
      vi.mocked(checkIntentEligibility).mockResolvedValue({ status });

      // Act
      const result = await run();

      // Assert
      expect(result).toEqual({ status });
      expect(transactionMock).not.toHaveBeenCalled();
    }
  );

  it("returns the bounds of an amount that is refused", async () => {
    // Arrange
    const min = { amountMinor: 50_000, currencyCode: "RUB" };
    const max = { amountMinor: 5_000_000, currencyCode: "RUB" };
    vi.mocked(checkIntentEligibility).mockResolvedValue({
      status: "invalid_amount",
      min,
      max,
    });

    // Act
    const result = await run();

    // Assert
    expect(result).toEqual({ status: "invalid_amount", min, max });
  });

  it("is rate limited at 20 keyed intents in the last hour and says when to retry", async () => {
    // Arrange: 20 intents, the oldest made 50 minutes ago.
    const times = Array.from(
      { length: MAX_KEYED },
      (_unused, index) => new Date(NOW.getTime() - (50 - index) * 60 * 1000)
    );
    vi.mocked(listKeyedIntentTimes).mockResolvedValue(times);

    // Act
    const result = await run();

    // Assert
    expect(result).toEqual({ status: "rate_limited", retryAfterSeconds: 600 });
    expect(insertPaymentIntent).not.toHaveBeenCalled();
    expect(listKeyedIntentTimes).toHaveBeenCalledWith(
      { userId: USER_ID, since: new Date(NOW.getTime() - HOUR_MS) },
      transactionHandle
    );
  });

  it("lets the 20th intent in", async () => {
    // Arrange
    vi.mocked(listKeyedIntentTimes).mockResolvedValue(
      Array.from({ length: MAX_KEYED - 1 }, () => NOW)
    );

    // Act
    const result = await run();

    // Assert
    expect(result.status).toBe("ready");
  });

  it("answers as a replay when the key's row appears inside the lock", async () => {
    // Arrange: the first lookup misses, the one under the lock finds the winner.
    vi.mocked(findIntentByKey)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(withPlan(intentRow()));

    // Act
    const result = await run();

    // Assert
    expect(result).toMatchObject({ status: "ready", isReplay: true });
    expect(insertPaymentIntent).not.toHaveBeenCalled();
  });

  it("answers a unique violation on the key as a replay, never as an error", async () => {
    // Arrange
    vi.mocked(insertPaymentIntent).mockRejectedValue(new FakeUniqueViolation());
    vi.mocked(findIntentByKey)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(withPlan(intentRow()));

    // Act
    const result = await run();

    // Assert
    expect(result).toMatchObject({ status: "ready", isReplay: true });
  });

  it("rethrows a unique violation that no row explains", async () => {
    // Arrange
    vi.mocked(insertPaymentIntent).mockRejectedValue(new FakeUniqueViolation());

    // Act / Assert
    await expect(run()).rejects.toBeInstanceOf(FakeUniqueViolation);
  });

  it("rethrows any other database failure", async () => {
    // Arrange
    vi.mocked(insertPaymentIntent).mockRejectedValue(
      new Error("connection lost")
    );

    // Act / Assert
    await expect(run()).rejects.toThrow("connection lost");
  });

  it("throws for a missing account", async () => {
    // Arrange
    vi.mocked(getUserById).mockResolvedValue(null);

    // Act / Assert
    await expect(run()).rejects.toThrow("missing account");
  });
});
