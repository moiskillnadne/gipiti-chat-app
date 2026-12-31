import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  alert: vi.fn(),
}));

vi.mock("@/app/sitemap", () => ({ default: () => Promise.resolve([]) }));
vi.mock("@/server/modules/indexnow/submit-recent-pages", () => ({
  submitRecentPages: mocks.submit,
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: mocks.alert,
}));

import { GET } from "@/app/api/cron/indexnow/route";
import { IndexNowRejectedError } from "@/server/integrations/indexnow/client";

const call = (secret = "cron-secret"): Promise<Response> =>
  GET(
    new Request("https://example.test/api/cron/indexnow", {
      headers: { authorization: `Bearer ${secret}` },
    })
  );

describe("GET /api/cron/indexnow", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    mocks.submit
      .mockReset()
      .mockResolvedValue({ outcome: "submitted", submittedCount: 2 });
    mocks.alert.mockReset();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("refuses a caller without the secret", async () => {
    const response = await call("wrong");

    expect(response.status).toBe(401);
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("answers with what was submitted", async () => {
    const response = await call();

    expect(await response.json()).toEqual({
      outcome: "submitted",
      submittedCount: 2,
    });
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("answers 500 and alerts with the status of a refusal", async () => {
    mocks.submit.mockRejectedValue(new IndexNowRejectedError(403));

    const response = await call();

    expect(response.status).toBe(500);
    expect(mocks.alert).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ status: 403 }),
      })
    );
  });
});
