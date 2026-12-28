import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudPaymentsRecurrentWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { resetSubscriptionPool } from "@/server/modules/billing/balance";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";

import { RECURRENT_RESET_DEDUP_WINDOW_MS } from "@/server/modules/subscription/charge-dates";

import { handleRecurrentWebhook } from "../recurrent";

// Every `db.select()...limit()` resolves the next queued row set, in the
// order the handler asks: the user's subscription, a newer active one, then
// the catalog entry.
const { selectResults, updateSet, dbMock } = vi.hoisted(() => {
  const queued: unknown[][] = [];
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    orderBy: () => selectChain,
    limit: async () => queued.shift() ?? [],
  };

  const mock = {
    select: vi.fn(() => selectChain),
    update: vi.fn(() => ({ set: updateSetMock })),
    execute: vi.fn(),
    transaction: <Result>(
      work: (executor: unknown) => Promise<Result>
    ): Promise<Result> => work(mock),
  };

  return { selectResults: queued, updateSet: updateSetMock, dbMock: mock };
});

vi.mock("@/server/db/connection", () => ({ db: dbMock }));
vi.mock("@/server/modules/billing/subscriptions", () => ({
  priceForCurrency: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({
  resetSubscriptionPool: vi.fn(),
}));

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const payload = {
  Id: "sc_1",
  AccountId: "user-1",
  Amount: 999,
  Status: "Active",
  SuccessfulTransactionsNumber: 1,
} as unknown as CloudPaymentsRecurrentWebhook;

const PERIOD_MOVED = expect.objectContaining({
  currentPeriodEnd: expect.any(Date),
});

const arrange = ({
  lastPaymentAgoMs,
  periodEndInMs = DAY_MS,
}: {
  lastPaymentAgoMs: number | null;
  periodEndInMs?: number;
}): void => {
  const now = Date.now();
  selectResults.push(
    [
      {
        id: "us-1",
        subscriptionId: "plan-1",
        currencyCode: "RUB",
        lastPaymentDate:
          lastPaymentAgoMs === null ? null : new Date(now - lastPaymentAgoMs),
        currentPeriodEnd: new Date(now + periodEndInMs),
      },
    ],
    // No newer active subscription.
    [],
    [
      {
        id: "plan-1",
        code: "basic",
        billingPeriod: "monthly",
        billingPeriodCount: 1,
      },
    ]
  );
};

describe("handleRecurrentWebhook, Active status", () => {
  beforeEach(() => {
    selectResults.length = 0;
    updateSet.mockClear();
    vi.mocked(resetSubscriptionPool).mockReset();
    vi.mocked(priceForCurrency).mockResolvedValue(99_900);
    vi.spyOn(console, "log").mockReturnValue(undefined);
  });

  it("skips the pool reset when pay applied the charge a moment ago", async () => {
    // Arrange
    arrange({ lastPaymentAgoMs: 5000 });

    // Act
    const response = await handleRecurrentWebhook(payload);

    // Assert
    expect(await response.json()).toEqual({ code: 0 });
    expect(resetSubscriptionPool).not.toHaveBeenCalled();
    expect(updateSet).not.toHaveBeenCalledWith(PERIOD_MOVED);
    expect(console.log).toHaveBeenCalledWith(
      "[CloudPayments:Recurrent] pool already reset by pay, skipped",
      expect.anything()
    );
  });

  it("resets the pool when the last payment is older than the window", async () => {
    // Arrange
    arrange({ lastPaymentAgoMs: RECURRENT_RESET_DEDUP_WINDOW_MS + 1000 });

    // Act
    await handleRecurrentWebhook(payload);

    // Assert
    expect(resetSubscriptionPool).toHaveBeenCalledOnce();
    expect(updateSet).toHaveBeenCalledWith(PERIOD_MOVED);
  });

  it("resets the pool when there was no payment before", async () => {
    // Arrange
    arrange({ lastPaymentAgoMs: null });

    // Act
    await handleRecurrentWebhook(payload);

    // Assert
    expect(resetSubscriptionPool).toHaveBeenCalledOnce();
  });

  it("recognises a charge `pay` applied hours ago by its date", async () => {
    // Arrange: paid three hours ago, the notification names that charge.
    const chargedAt = new Date(Date.now() - 3 * HOUR_MS);
    arrange({ lastPaymentAgoMs: 3 * HOUR_MS });

    // Act
    await handleRecurrentWebhook({
      ...payload,
      LastTransactionDate: chargedAt.toISOString().slice(0, 19),
    });

    // Assert
    expect(resetSubscriptionPool).not.toHaveBeenCalled();
    expect(updateSet).not.toHaveBeenCalledWith(PERIOD_MOVED);
  });

  it("answers 13 when the database fails, so the notification is repeated", async () => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    arrange({ lastPaymentAgoMs: null });
    vi.mocked(resetSubscriptionPool).mockRejectedValue(new Error("db down"));

    // Act
    const response = await handleRecurrentWebhook(payload);

    // Assert
    expect(await response.json()).toEqual({ code: 13 });
  });

  it("resets the pool when the stored period is already over", async () => {
    // Arrange
    arrange({ lastPaymentAgoMs: 5000, periodEndInMs: -1000 });

    // Act
    await handleRecurrentWebhook(payload);

    // Assert
    expect(resetSubscriptionPool).toHaveBeenCalledOnce();
  });
});

describe("handleRecurrentWebhook, a cancelled row", () => {
  beforeEach(() => {
    selectResults.length = 0;
    updateSet.mockClear();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it.each(["Cancelled", "Expired", "PastDue", "Rejected"])(
    "ignores a %s notification",
    async (status) => {
      // Arrange
      selectResults.push([{ id: "us-1", status: "cancelled" }]);

      // Act
      const response = await handleRecurrentWebhook({
        ...payload,
        Status: status,
      } as CloudPaymentsRecurrentWebhook);

      // Assert
      expect(await response.json()).toEqual({ code: 0 });
      expect(updateSet).not.toHaveBeenCalled();
    }
  );
});
