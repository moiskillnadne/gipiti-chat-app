import { beforeEach, describe, expect, it, vi } from "vitest";

import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";
import { cancelSubscription } from "@/server/integrations/cloudpayments/cloudpayments";
import { handleRefundWebhook } from "@/server/webhooks/cloudpayments/handlers/refund";

const state = vi.hoisted(() => ({
  rows: [] as unknown[][],
  update: vi.fn(),
}));

vi.mock("@/server/db/connection", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => state.rows.shift() ?? [] }),
      }),
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: async () => state.update(values),
      }),
    }),
  },
}));
vi.mock("@/server/integrations/cloudpayments/cloudpayments", () => ({
  cancelSubscription: vi.fn(),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: async () => 2,
}));
vi.mock("@/server/modules/billing/refund", () => ({
  applyPaymentRefund: async () => ({
    status: "duplicate",
    isFullyRefunded: true,
  }),
}));

const refund = () =>
  handleRefundWebhook({
    TransactionId: 2,
    PaymentTransactionId: 1,
    Amount: 990,
  });

describe("a full refund of a subscription payment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.rows = [
      [
        {
          userId: "user-1",
          kind: "subscription",
          currencyCode: "RUB",
          externalSubscriptionId: "sc_1",
        },
      ],
      [{ id: "row-1", externalSubscriptionId: "sc_1" }],
    ];
    vi.spyOn(console, "log").mockImplementation(() => {
      // Quiet.
    });
    vi.spyOn(console, "error").mockImplementation(() => {
      // Logged on purpose.
    });
  });

  it("asks for the notification again when the cancel gets no answer", async () => {
    vi.mocked(cancelSubscription).mockRejectedValue(
      new OutboundTimeoutError("CloudPayments", 1)
    );

    const response = await refund();

    await expect(response.json()).resolves.toEqual({ code: 13 });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("closes the row and acknowledges once the cancel is answered", async () => {
    vi.mocked(cancelSubscription).mockResolvedValue({
      Success: true,
    } as never);

    const response = await refund();

    await expect(response.json()).resolves.toEqual({ code: 0 });
    expect(state.update).toHaveBeenCalledOnce();
  });
});
