import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OpsAlert } from "@/server/modules/alerts/ops-alert";

const mocks = vi.hoisted(() => ({
  env: { isProductionDeployment: true },
  redis: { current: null as unknown },
  send: vi.fn(),
  fetch: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock("@vercel/functions", () => ({ waitUntil: mocks.waitUntil }));
vi.mock("@/server/env", () => mocks.env);
vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => mocks.redis.current,
}));
vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: { from: "sender", forwardTo: "owner" },
  resend: { emails: { send: mocks.send } },
}));

const ALERT: OpsAlert = {
  key: "test-kind",
  title: "Что-то сломалось",
  message: "Проверьте платёж.",
  details: { userId: "user-1", amount: 5 },
  dedupeId: "case-1",
};

/** The limiter keeps its memory in module state: a fresh module per test. */
const load = async () => {
  vi.resetModules();
  return await import("@/server/modules/alerts/send-ops-alert");
};

const createFakeRedis = () => {
  const values = new Map<string, number>();
  return {
    set: vi.fn((key: string) => {
      if (values.has(key)) {
        return Promise.resolve(null);
      }
      values.set(key, 1);
      return Promise.resolve("OK");
    }),
    incr: vi.fn((key: string) => {
      values.set(key, (values.get(key) ?? 0) + 1);
      return Promise.resolve(values.get(key));
    }),
    expire: vi.fn(() => Promise.resolve(1)),
  };
};

describe("sendOpsAlert", () => {
  beforeEach(() => {
    mocks.env.isProductionDeployment = true;
    mocks.redis.current = createFakeRedis();
    mocks.send.mockReset().mockResolvedValue({ error: null });
    mocks.fetch.mockReset().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", mocks.fetch);
    vi.stubEnv("OPS_ALERT_TELEGRAM_BOT_TOKEN", "");
    vi.stubEnv("OPS_ALERT_TELEGRAM_CHAT_ID", "");
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it("only writes the log line outside production", async () => {
    mocks.env.isProductionDeployment = false;
    const { sendOpsAlert } = await load();

    const outcome = await sendOpsAlert(ALERT);

    expect(outcome).toBe("logged_only");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "[ops-alert]",
      expect.objectContaining({ key: "test-kind", userId: "user-1" })
    );
  });

  it("sends an e-mail when Telegram is not set up", async () => {
    const { sendOpsAlert } = await load();

    const outcome = await sendOpsAlert(ALERT);

    expect(outcome).toBe("email");
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "owner",
        subject: "GIPITI: Что-то сломалось",
        text: expect.stringContaining("userId: user-1"),
      })
    );
  });

  it("sends to Telegram as plain text when both values are set", async () => {
    vi.stubEnv("OPS_ALERT_TELEGRAM_BOT_TOKEN", "bot-token");
    vi.stubEnv("OPS_ALERT_TELEGRAM_CHAT_ID", "42");
    const { sendOpsAlert } = await load();

    const outcome = await sendOpsAlert(ALERT);

    expect(outcome).toBe("telegram");
    expect(mocks.send).not.toHaveBeenCalled();
    const [, init] = mocks.fetch.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.chat_id).toBe("42");
    expect(body).not.toHaveProperty("parse_mode");
  });

  it.each([
    [
      "answers an error",
      () => Promise.resolve(new Response("", { status: 403 })),
    ],
    ["cannot be reached", () => Promise.reject(new TypeError("bot-token"))],
  ])("falls back to e-mail when Telegram %s", async (_name, answer) => {
    vi.stubEnv("OPS_ALERT_TELEGRAM_BOT_TOKEN", "bot-token");
    vi.stubEnv("OPS_ALERT_TELEGRAM_CHAT_ID", "42");
    mocks.fetch.mockImplementation(answer);
    const { sendOpsAlert } = await load();

    const outcome = await sendOpsAlert(ALERT);

    expect(outcome).toBe("email");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "bot-token"
    );
  });

  it("sends one kind and case once an hour", async () => {
    const { sendOpsAlert } = await load();

    await sendOpsAlert(ALERT);
    const repeat = await sendOpsAlert(ALERT);
    const other = await sendOpsAlert({ ...ALERT, dedupeId: "case-2" });

    expect(repeat).toBe("suppressed");
    expect(other).toBe("email");
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["with Redis", () => createFakeRedis()],
    ["without Redis", () => null],
    [
      "with Redis down",
      () => ({ set: () => Promise.reject(new Error("down")) }),
    ],
  ])("caps one kind per hour %s", async (_name, buildRedis) => {
    mocks.redis.current = buildRedis();
    const { sendOpsAlert } = await load();

    for (let index = 0; index < 15; index++) {
      await sendOpsAlert({ ...ALERT, dedupeId: `case-${index}` });
    }

    expect(mocks.send).toHaveBeenCalledTimes(10);
    expect(mocks.send.mock.calls[9][0].text).toContain("последнее сообщение");
  });

  it("still dedupes in memory when Redis is down", async () => {
    mocks.redis.current = { set: () => Promise.reject(new Error("down")) };
    const { sendOpsAlert } = await load();

    expect(await sendOpsAlert(ALERT)).toBe("email");
    expect(await sendOpsAlert(ALERT)).toBe("suppressed");
  });

  it("answers failed, and does not throw, when nothing can deliver", async () => {
    mocks.send.mockRejectedValue(new Error("resend down"));
    const { sendOpsAlert } = await load();

    await expect(sendOpsAlert(ALERT)).resolves.toBe("failed");
  });

  it("gives up on a delivery that hangs", async () => {
    vi.useFakeTimers();
    mocks.send.mockReturnValue(
      new Promise(() => {
        // Never settles.
      })
    );
    const { sendOpsAlert } = await load();

    const sending = sendOpsAlert(ALERT);
    await vi.advanceTimersByTimeAsync(8000);

    await expect(sending).resolves.toBe("failed");
    vi.useRealTimers();
  });

  it("hides an e-mail address that reached a value", async () => {
    const { sendOpsAlert } = await load();

    await sendOpsAlert({
      ...ALERT,
      title: "Ошибка у someone@example.test",
      details: { userId: "someone@example.test" },
    });

    const [{ text, subject }] = mocks.send.mock.calls[0];
    expect(`${subject}${text}`).not.toContain("example.test");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      'userId":"someone'
    );
  });

  it("schedules the sending without making the caller wait", async () => {
    const { scheduleOpsAlert } = await load();

    scheduleOpsAlert(ALERT);

    expect(mocks.waitUntil).toHaveBeenCalledWith(expect.any(Promise));
  });
});
