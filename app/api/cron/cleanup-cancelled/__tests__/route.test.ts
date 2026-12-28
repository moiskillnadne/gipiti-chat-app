import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/cron/cleanup-cancelled/route";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { closeCancelledSubscriptions } from "@/server/modules/subscription/close-cancelled-subscriptions";
import { closeSupersededSubscriptions } from "@/server/modules/subscription/close-superseded-subscriptions";

vi.mock("@/server/modules/subscription/close-cancelled-subscriptions", () => ({
  closeCancelledSubscriptions: vi.fn(),
}));
vi.mock("@/server/modules/subscription/close-superseded-subscriptions", () => ({
  closeSupersededSubscriptions: vi.fn(),
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
  sendOpsAlert: vi.fn(),
}));

describe("GET /api/cron/cleanup-cancelled", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("adds up the rows that failed in both jobs and alerts", async () => {
    vi.mocked(closeCancelledSubscriptions).mockResolvedValue({
      cleaned: 2,
      failedCount: 1,
    });
    vi.mocked(closeSupersededSubscriptions).mockResolvedValue({
      closed: 0,
      failedCount: 2,
      deferredCount: 0,
    });

    const response = await GET(
      new Request("https://example.test/api/cron/cleanup-cancelled", {
        headers: { authorization: "Bearer cron-secret" },
      })
    );

    expect(await response.json()).toMatchObject({
      cleaned: 2,
      failedCount: 3,
    });
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeId: "cleanup-cancelled:partial" })
    );
  });
});
