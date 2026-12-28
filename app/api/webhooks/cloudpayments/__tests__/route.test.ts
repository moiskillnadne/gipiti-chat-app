import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/webhooks/cloudpayments/route";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { handleCheckWebhook } from "@/server/webhooks/cloudpayments/handlers/check";
import { handlePayWebhook } from "@/server/webhooks/cloudpayments/handlers/pay";
import { handleRecurrentWebhook } from "@/server/webhooks/cloudpayments/handlers/recurrent";
import { handleRefundWebhook } from "@/server/webhooks/cloudpayments/handlers/refund";
import { isValidWebhookSignature } from "@/server/webhooks/cloudpayments/signature";

vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/webhooks/cloudpayments/referral-hook", () => ({
  reconcileReferralAfterWebhook: vi.fn(),
}));
vi.mock("@/server/integrations/cloudpayments/cloudpayments-config", () => ({
  getCloudPaymentsConfig: () => ({ apiSecret: "secret" }),
}));
vi.mock("@/server/webhooks/cloudpayments/signature", () => ({
  isValidWebhookSignature: vi.fn(),
}));
vi.mock("@/server/webhooks/cloudpayments/handlers/cancel", () => ({
  handleCancelWebhook: vi.fn(),
}));
vi.mock("@/server/webhooks/cloudpayments/handlers/check", () => ({
  handleCheckWebhook: vi.fn(),
}));
vi.mock("@/server/webhooks/cloudpayments/handlers/fail", () => ({
  handleFailWebhook: vi.fn(),
}));
vi.mock("@/server/webhooks/cloudpayments/handlers/pay", () => ({
  handlePayWebhook: vi.fn(),
}));
vi.mock("@/server/webhooks/cloudpayments/handlers/recurrent", () => ({
  handleRecurrentWebhook: vi.fn(),
}));
vi.mock("@/server/webhooks/cloudpayments/handlers/refund", () => ({
  handleRefundWebhook: vi.fn(),
}));

const USER_ID = "3f0c1d2e-1111-4222-8333-944455556666";

const notify = (type: string, payload: unknown): Promise<Response> =>
  POST(
    new Request(
      `https://example.test/api/webhooks/cloudpayments?type=${type}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Content-HMAC": "signature",
        },
        body: JSON.stringify(payload),
      }
    )
  );

const PAYMENT = {
  TransactionId: 777,
  AccountId: USER_ID,
  Email: "payer@example.test",
  Token: "card-token",
};

describe("CloudPayments webhook alerts", () => {
  beforeEach(() => {
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.mocked(isValidWebhookSignature).mockReturnValue(true);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it.each([
    ["pay", handlePayWebhook],
    ["refund", handleRefundWebhook],
  ])("alerts when %s answers a non-zero code", async (type, handler) => {
    vi.mocked(handler).mockResolvedValue(Response.json({ code: 13 }));

    const response = await notify(type, PAYMENT);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"code":13}');
    const [alert] = vi.mocked(scheduleOpsAlert).mock.calls[0];
    expect(alert.details).toMatchObject({
      type,
      transactionId: "777",
      userId: USER_ID,
      answerCode: 13,
    });
    expect(JSON.stringify(alert)).not.toContain("example.test");
    expect(JSON.stringify(alert)).not.toContain("card-token");
  });

  it("does not send an AccountId that is not a user id", async () => {
    vi.mocked(handlePayWebhook).mockResolvedValue(Response.json({ code: 13 }));

    await notify("pay", { ...PAYMENT, AccountId: "someone@example.test" });

    expect(
      JSON.stringify(vi.mocked(scheduleOpsAlert).mock.calls)
    ).not.toContain("example.test");
  });

  it("alerts and rethrows when a handler throws", async () => {
    const failure = new Error("boom");
    vi.mocked(handleRecurrentWebhook).mockRejectedValue(failure);

    await expect(
      notify("recurrent", { Id: "sc_1", Status: "Active" })
    ).rejects.toBe(failure);
    expect(scheduleOpsAlert).toHaveBeenCalledOnce();
  });

  it("alerts when a recurrent notification cannot be read", async () => {
    const response = await notify("recurrent", {});

    expect(response.status).toBe(400);
    expect(scheduleOpsAlert).toHaveBeenCalledOnce();
  });

  it("stays quiet for a recorded payment", async () => {
    vi.mocked(handlePayWebhook).mockResolvedValue(Response.json({ code: 0 }));

    await notify("pay", PAYMENT);

    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("stays quiet for a refused check", async () => {
    vi.mocked(handleCheckWebhook).mockResolvedValue(
      Response.json({ code: 13 })
    );

    await notify("check", PAYMENT);

    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("stays quiet for an invalid signature", async () => {
    vi.mocked(isValidWebhookSignature).mockReturnValue(false);

    const response = await notify("pay", PAYMENT);

    expect(response.status).toBe(401);
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });
});
