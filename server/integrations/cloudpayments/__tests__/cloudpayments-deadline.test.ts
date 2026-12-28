import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";
import {
  CLOUDPAYMENTS_TIMEOUT_MS,
  cancelSubscription,
  createSubscription,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));

vi.mock("@/server/integrations/cloudpayments/cloudpayments-config", () => ({
  CLOUDPAYMENTS_API_URL: "https://provider.test",
  getCloudPaymentsConfig: () => ({ publicId: "id", apiSecret: "secret" }),
}));

const timeOut = (): void => {
  const limit = new AbortController();
  limit.abort(new DOMException("limit", "TimeoutError"));
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) =>
    Promise.reject(init?.signal?.reason)
  );
};

describe("CloudPayments calls that get no answer", () => {
  const log = vi.fn();

  beforeEach(() => {
    log.mockClear();
    vi.spyOn(console, "error").mockImplementation(log);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("has a time limit on every call", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ Success: true })
    );

    await getSubscription("sc_1");

    expect(timeout).toHaveBeenCalledWith(CLOUDPAYMENTS_TIMEOUT_MS);
  });

  it("reports a write as unknown, with the operation and the id", async () => {
    timeOut();

    await expect(cancelSubscription("sc_1")).rejects.toBeInstanceOf(
      OutboundTimeoutError
    );

    expect(log).toHaveBeenCalledWith(
      "[CloudPayments] write outcome unknown",
      expect.objectContaining({
        operation: "/subscriptions/cancel",
        subscriptionId: "sc_1",
      })
    );
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "cloudpayments-write-unknown",
        details: expect.objectContaining({
          operation: "/subscriptions/cancel",
          recurrentId: "sc_1",
        }),
      })
    );
  });

  it("only throws for a read", async () => {
    timeOut();

    await expect(getSubscription("sc_1")).rejects.toBeInstanceOf(
      OutboundTimeoutError
    );

    expect(log).not.toHaveBeenCalled();
  });

  it("sends the idempotency id of a create", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ Success: true }));

    await createSubscription({ requestId: "request-1" } as never);

    expect(fetchSpy.mock.calls[0][1]?.headers).toMatchObject({
      "X-Request-ID": "request-1",
    });
  });
});
