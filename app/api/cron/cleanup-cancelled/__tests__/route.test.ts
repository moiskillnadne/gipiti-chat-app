import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/cron/cleanup-cancelled/route";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { assignFreePlan } from "@/server/modules/subscription/subscription-init";

vi.mock("@/server/db/connection", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async () => [
          { id: "row-1", userId: "user-1" },
          { id: "row-2", userId: "user-2" },
        ],
      }),
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  },
}));
vi.mock(
  "@/server/modules/subscription/queries/get-active-user-subscription",
  () => ({ getActiveUserSubscription: vi.fn(async () => null) })
);
vi.mock("@/server/modules/subscription/subscription-init", () => ({
  assignFreePlan: vi.fn(),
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

  it("counts a failed downgrade and alerts", async () => {
    vi.mocked(assignFreePlan)
      .mockRejectedValueOnce(new Error("db"))
      .mockResolvedValueOnce(undefined);

    const response = await GET(
      new Request("https://example.test/api/cron/cleanup-cancelled", {
        headers: { authorization: "Bearer cron-secret" },
      })
    );

    expect(await response.json()).toMatchObject({ failedCount: 1 });
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeId: "cleanup-cancelled:partial" })
    );
  });
});
