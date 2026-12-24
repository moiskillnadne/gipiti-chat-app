import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudPaymentsRecurrentWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { resetSubscriptionPool } from "@/server/modules/billing/balance";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";

import {
  handleRecurrentWebhook,
  RECURRENT_RESET_DEDUP_WINDOW_MS,
} from "../recurrent";

// Every `db.select()...limit()` resolves the next queued row set, in the
// order the handler asks: the user's subscription, then the catalog entry.
const { selectResults, updateSet, dbMock } = vi.hoisted(() => {
  const queued: unknown[][] = [];
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    limit: async () => queued.shift() ?? [],
  };

  return {
    selectResults: queued,
    updateSet: updateSetMock,
    dbMock: {
      select: vi.fn(() => selectChain),
      update: vi.fn(() => ({ set: updateSetMock })),
    },
  };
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
} as unknown as CloudPaymentsRecurrentWebhook;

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
    expect(updateSet).toHaveBeenCalledOnce();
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
    expect(updateSet).toHaveBeenCalledOnce();
  });

  it("resets the pool when there was no payment before", async () => {
    // Arrange
    arrange({ lastPaymentAgoMs: null });

    // Act
    await handleRecurrentWebhook(payload);

    // Assert
    expect(resetSubscriptionPool).toHaveBeenCalledOnce();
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
