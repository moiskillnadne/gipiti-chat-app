import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/cron/subscription-discounts/route";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { reconcileDiscounts } from "@/server/modules/subscription/discount/reconcile-discounts";

vi.mock("@/server/modules/subscription/discount/reconcile-discounts", () => ({
  reconcileDiscounts: vi.fn(),
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
  sendOpsAlert: vi.fn(),
}));

const request = (secret: string): Request =>
  new Request("https://example.test/api/cron/subscription-discounts", {
    headers: { authorization: `Bearer ${secret}` },
  });

describe("GET /api/cron/subscription-discounts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.spyOn(console, "log").mockReturnValue(undefined);
  });

  it("alerts when a discount was left undone", async () => {
    vi.mocked(reconcileDiscounts).mockResolvedValue({
      processed: 2,
      failedCount: 1,
      deferredCount: 0,
    });

    const response = await GET(request("cron-secret"));

    expect(await response.json()).toMatchObject({ failedCount: 1 });
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeId: "subscription-discounts:partial" })
    );
  });

  it("runs nothing without the secret", async () => {
    const response = await GET(request("wrong"));

    expect(response.status).toBe(401);
    expect(reconcileDiscounts).not.toHaveBeenCalled();
  });
});
