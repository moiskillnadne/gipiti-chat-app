import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudPaymentsRecurrentWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { creditTopupForIntent } from "@/server/modules/billing/balance";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";
import { handlePayWebhook } from "@/server/webhooks/cloudpayments/handlers/pay";
import { handleRecurrentWebhook } from "@/server/webhooks/cloudpayments/handlers/recurrent";
import { handleRefundWebhook } from "@/server/webhooks/cloudpayments/handlers/refund";
import { watchMoneyWebhook } from "@/server/webhooks/cloudpayments/payment-alerts";

// Every `db.select()...limit()` call resolves the next queued row set.
const { selectResults, dbMock } = vi.hoisted(() => {
  const queuedSelectResults: unknown[][] = [];
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    orderBy: () => selectChain,
    limit: async () => queuedSelectResults.shift() ?? [],
  };

  const mock = {
    select: () => selectChain,
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    insert: () => ({
      values: () => ({ onConflictDoNothing: () => Promise.resolve() }),
    }),
    execute: () => Promise.resolve(),
    transaction: <Result>(
      work: (executor: unknown) => Promise<Result>
    ): Promise<Result> => work(mock),
  };

  return { selectResults: queuedSelectResults, dbMock: mock };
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

const USER_ID = "3f0c1d2e-1111-4222-8333-944455556666";

const intent = (
  status: string,
  externalTransactionId: string | null
): Record<string, unknown> => ({
  id: "intent-1",
  sessionId: "ps_1",
  userId: USER_ID,
  kind: "topup",
  amount: 10_000,
  status,
  externalTransactionId,
});

const payTopup = (transactionId: number): Promise<Response> =>
  handlePayWebhook({
    AccountId: USER_ID,
    Amount: 100,
    Currency: "RUB",
    TransactionId: transactionId,
    Data: JSON.stringify({ kind: "topup", sessionId: "ps_1" }),
  } as Parameters<typeof handlePayWebhook>[0]);

const alerts = () => vi.mocked(scheduleOpsAlert).mock.calls.map(([a]) => a);

describe("a second payment of one top-up", () => {
  beforeEach(() => {
    selectResults.length = 0;
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.mocked(creditTopupForIntent).mockReset();
    vi.spyOn(console, "log").mockReturnValue(undefined);
  });

  it("alerts with both transactions when the intent is already credited", async () => {
    // The intent, then no intent under the new transaction id.
    selectResults.push([intent("succeeded", "111")], []);

    const response = await payTopup(222);

    expect(await response.json()).toEqual({ code: 0 });
    expect(alerts()).toEqual([
      expect.objectContaining({
        dedupeId: "topup_paid_twice:222",
        details: expect.objectContaining({
          transactionId: "222",
          creditedTransactionId: "111",
          userId: USER_ID,
        }),
      }),
    ]);
  });

  it("alerts when the credit was taken by another transaction meanwhile", async () => {
    selectResults.push(
      [intent("pending", null)],
      [],
      [intent("succeeded", "111")]
    );
    vi.mocked(creditTopupForIntent).mockResolvedValue(null);

    const response = await payTopup(222);

    expect(await response.json()).toEqual({ code: 0 });
    expect(alerts()[0].details).toMatchObject({
      creditedTransactionId: "111",
    });
  });

  it("stays quiet when the same transaction is delivered twice at once", async () => {
    selectResults.push(
      [intent("pending", null)],
      [],
      [intent("succeeded", "222")]
    );
    vi.mocked(creditTopupForIntent).mockResolvedValue(null);

    await payTopup(222);

    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });
});

describe("a renewal that cannot be credited", () => {
  beforeEach(() => {
    selectResults.length = 0;
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.mocked(priceForCurrency).mockResolvedValue(null);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("is refused, so that the route alerts and the provider repeats it", async () => {
    const row = {
      id: "row-1",
      userId: USER_ID,
      subscriptionId: "plan-1",
      currencyCode: "RUB",
      status: "active",
      createdAt: new Date(0),
      lastPaymentDate: null,
      currentPeriodEnd: new Date(0),
    };
    const catalog = { billingPeriod: "monthly", billingPeriodCount: 1 };
    // The row, no newer active one, the catalogue entry.
    selectResults.push([row], [], [catalog]);

    const response = await handleRecurrentWebhook({
      Id: "sc_1",
      AccountId: USER_ID,
      Status: "Active",
      Amount: 100,
      TransactionId: 0,
      SuccessfulTransactionsNumber: 1,
    } as CloudPaymentsRecurrentWebhook);

    expect(await response.json()).toEqual({ code: 13 });
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });
});

describe("a refund of a payment that is not recorded yet", () => {
  const refund = (refundedAt: Date): Promise<Response> => {
    const payload = {
      TransactionId: 5,
      PaymentTransactionId: 4,
      Amount: 100,
      DateTime: refundedAt.toISOString().slice(0, 19).replace("T", " "),
    };

    return watchMoneyWebhook("refund", payload, () =>
      handleRefundWebhook(payload)
    );
  };

  beforeEach(() => {
    selectResults.length = 0;
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("alerts once a day while it asks for the refund again", async () => {
    const response = await refund(new Date());

    expect(await response.json()).toEqual({ code: 13 });
    expect(alerts()).toEqual([
      expect.objectContaining({
        key: "payment-webhook-failed",
        dedupeSeconds: 86_400,
      }),
    ]);
  });

  it("asks for a person once it is a day old", async () => {
    const response = await refund(new Date(Date.now() - 2 * 86_400_000));

    expect(await response.json()).toEqual({ code: 0 });
    expect(alerts()).toEqual([
      expect.objectContaining({
        key: "payment-needs-reconciliation",
        dedupeId: "refund_without_payment:5",
      }),
    ]);
  });
});
