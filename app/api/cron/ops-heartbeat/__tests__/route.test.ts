import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { isProductionDeployment: true },
  send: vi.fn(),
  getRate: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock("@vercel/functions", () => ({ waitUntil: mocks.waitUntil }));
vi.mock("@/server/env", () => mocks.env);
vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => null,
}));
vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: { from: "sender", forwardTo: "owner" },
  resend: { emails: { send: mocks.send } },
}));
vi.mock("@/server/modules/billing/fx", () => ({
  getLatestStoredRate: mocks.getRate,
}));

import { GET } from "@/app/api/cron/ops-heartbeat/route";

const call = (): Promise<Response> =>
  GET(
    new Request("https://example.test/api/cron/ops-heartbeat", {
      headers: { authorization: "Bearer cron-secret" },
    })
  );

describe("GET /api/cron/ops-heartbeat", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("OPS_ALERT_TELEGRAM_BOT_TOKEN", "");
    mocks.env.isProductionDeployment = true;
    mocks.send.mockReset().mockResolvedValue({ error: null });
    mocks.getRate
      .mockReset()
      .mockResolvedValue({ rate: 80, fetchedAt: new Date() });
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("sends a calm message every time and logs no error", async () => {
    await call();
    const response = await call();

    expect(await response.json()).toEqual({ outcome: "email" });
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "GIPITI: Оповещения работают",
        text: expect.stringContaining("rubRate: 80"),
      })
    );
    expect(console.error).not.toHaveBeenCalled();
  });

  it("still sends when the rate cannot be read", async () => {
    mocks.getRate.mockRejectedValue(new Error("db down"));

    const response = await call();

    expect(await response.json()).toEqual({ outcome: "email" });
    expect(mocks.send.mock.calls[0][0].text).not.toContain("rubRate");
  });

  it("only logs outside production", async () => {
    mocks.env.isProductionDeployment = false;

    const response = await call();

    expect(await response.json()).toEqual({ outcome: "logged_only" });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("answers 500 when the message cannot be delivered", async () => {
    mocks.send.mockRejectedValue(new Error("resend down"));

    const response = await call();

    expect(response.status).toBe(500);
    expect(mocks.send.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
