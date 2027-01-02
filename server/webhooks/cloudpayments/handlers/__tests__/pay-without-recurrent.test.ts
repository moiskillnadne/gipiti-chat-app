import { beforeEach, describe, expect, it, vi } from "vitest";

import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { ensureBalance } from "@/server/modules/billing/balance";
import {
  getSubscriptionByCode,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import { applySubscriptionCharge } from "@/server/webhooks/cloudpayments/handlers/apply-subscription-charge";
import { handlePayWebhook } from "@/server/webhooks/cloudpayments/handlers/pay";

// No intent under the session or the transaction; then the paying user.
const { selectResults, dbMock } = vi.hoisted(() => {
  const queuedSelectResults: unknown[][] = [];
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    orderBy: () => selectChain,
    limit: async () => queuedSelectResults.shift() ?? [],
  };

  return {
    selectResults: queuedSelectResults,
    dbMock: { select: () => selectChain },
  };
});

vi.mock("@/server/db/connection", () => ({ db: dbMock }));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({
  creditTopupForIntent: vi.fn(),
  ensureBalance: vi.fn(),
  resetSubscriptionPool: vi.fn(),
}));
vi.mock("@/server/modules/billing/subscriptions", () => ({
  getSubscriptionByCode: vi.fn(),
  priceForCurrency: vi.fn(),
}));
vi.mock(
  "@/server/webhooks/cloudpayments/handlers/apply-subscription-charge",
  () => ({
    alertExtraDiscountCharge: vi.fn(),
    applySubscriptionCharge: vi.fn(),
    isUnwanted: vi.fn(() => false),
  })
);

const USER_ID = "3f0c1d2e-1111-4222-8333-944455556666";

const pay = async (
  paymentMethod: string | undefined,
  subscriptionId?: string
): Promise<unknown> => {
  // The existing-row lookup runs only with a SubscriptionId.
  selectResults.push(...(subscriptionId ? [[]] : []), [], [{ id: USER_ID }]);
  const response = await handlePayWebhook({
    AccountId: USER_ID,
    Amount: 999,
    Currency: "RUB",
    TransactionId: 222,
    PaymentMethod: paymentMethod,
    SubscriptionId: subscriptionId,
    Data: JSON.stringify({ planName: "basic_monthly" }),
  } as Parameters<typeof handlePayWebhook>[0]);

  return await response.json();
};

describe("a subscription paid without a recurrent", () => {
  beforeEach(() => {
    selectResults.length = 0;
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.mocked(getSubscriptionByCode).mockResolvedValue({
      id: "plan-1",
      code: "basic_monthly",
    } as Awaited<ReturnType<typeof getSubscriptionByCode>>);
    vi.mocked(priceForCurrency).mockResolvedValue(99_900);
    vi.mocked(ensureBalance).mockResolvedValue({
      currencyCode: "RUB",
    } as Awaited<ReturnType<typeof ensureBalance>>);
    vi.mocked(applySubscriptionCharge).mockResolvedValue({
      outcome: "applied",
      shouldStopRecurrent: false,
      isBeyondDiscount: false,
    } as Awaited<ReturnType<typeof applySubscriptionCharge>>);
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it.each(["Sbp", "TinkoffPay", "T-Pay"])(
    "alerts for %s and still answers 0",
    async (paymentMethod) => {
      expect(await pay(paymentMethod)).toEqual({ code: 0 });

      expect(scheduleOpsAlert).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          dedupeId: "subscription_without_recurrent:222",
        })
      );
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining("CRITICAL")
      );
    }
  );

  it.each([undefined, "Card"])(
    "stays quiet for a card charge (%s)",
    async (paymentMethod) => {
      expect(await pay(paymentMethod)).toEqual({ code: 0 });

      expect(scheduleOpsAlert).not.toHaveBeenCalled();
    }
  );

  it("stays quiet for SBP that came with a recurrent", async () => {
    expect(await pay("Sbp", "sc_1")).toEqual({ code: 0 });

    expect(applySubscriptionCharge).toHaveBeenCalled();
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });
});
