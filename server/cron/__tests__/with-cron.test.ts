import { beforeEach, describe, expect, it, vi } from "vitest";

import { CronFailureError, withCron } from "@/server/cron/with-cron";
import {
  scheduleOpsAlert,
  sendOpsAlert,
} from "@/server/modules/alerts/send-ops-alert";

vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
  sendOpsAlert: vi.fn(),
}));

const call = (
  handler: (request: Request) => Promise<Response>,
  { secret = "cron-secret", query = "" } = {}
): Promise<Response> =>
  handler(
    new Request(`https://example.test/api/cron/job${query}`, {
      headers: { authorization: `Bearer ${secret}` },
    })
  );

describe("withCron", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.mocked(sendOpsAlert).mockReset().mockResolvedValue("email");
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("answers 401 to a wrong secret without running the job", async () => {
    const run = vi.fn();

    const response = await call(withCron({ name: "job", run }), {
      secret: "wrong",
    });

    expect(response.status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it("answers the job's result and logs one line with the duration", async () => {
    const run = vi.fn(async () => ({ done: 2, failedCount: 0 }));

    const response = await call(withCron({ name: "job", run }));

    expect(await response.json()).toEqual({ done: 2, failedCount: 0 });
    expect(console.log).toHaveBeenCalledWith("[cron] run", {
      name: "job",
      isOk: true,
      failedCount: 0,
      durationMs: expect.any(Number),
    });
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("alerts on a reported failedCount above zero", async () => {
    const run = vi.fn(async () => ({ failedCount: 3 }));

    const response = await call(withCron({ name: "job", run }));

    expect(response.status).toBe(200);
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "cron-failed",
        dedupeId: "job:partial",
        details: { cron: "job", failedCount: 3 },
      })
    );
  });

  it("answers 500 and alerts when the job throws, without the message", async () => {
    const run = vi.fn(() => Promise.reject(new Error("secret value")));

    const response = await call(withCron({ name: "job", run }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Cron job failed" });
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeId: "job" })
    );
    expect(
      JSON.stringify(vi.mocked(scheduleOpsAlert).mock.calls)
    ).not.toContain("secret value");
  });

  it("puts the details of a deliberate failure into the alert", async () => {
    const run = vi.fn(() =>
      Promise.reject(new CronFailureError("timeout", { reason: "timeout" }))
    );

    await call(withCron({ name: "job", run }));

    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ reason: "timeout" }),
      })
    );
  });

  it("sends a test alert instead of running the job for ?test=1", async () => {
    const run = vi.fn();

    const response = await call(withCron({ name: "job", run }), {
      query: "?test=1",
    });

    expect(await response.json()).toEqual({ outcome: "email" });
    expect(sendOpsAlert).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  });
});
