import { beforeEach, describe, expect, it, vi } from "vitest";

import { chargeUsageSafe } from "@/app/(chat)/api/chat/_lib/charge";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { chargeUsage } from "@/server/modules/billing/balance";

vi.mock("@/server/modules/billing/balance", () => ({ chargeUsage: vi.fn() }));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));

const ARGS = {
  userId: "user-1",
  chatId: "chat-1",
  modelId: "model-1",
  usdCost: 0.25,
};

const rolledBack = (): Error =>
  Object.assign(new Error("deadlock"), {
    name: "PostgresError",
    severity: "ERROR",
    code: "40P01",
  });

const run = async (): Promise<void> => {
  const charging = chargeUsageSafe(ARGS, "chat usage");
  await vi.runAllTimersAsync();
  await charging;
};

describe("chargeUsageSafe", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(chargeUsage).mockReset();
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it("charges once and stays quiet on success", async () => {
    vi.mocked(chargeUsage).mockResolvedValue({
      amount: 1,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: 0,
      transactionId: "t",
    });

    await run();

    expect(chargeUsage).toHaveBeenCalledOnce();
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("retries a charge the database rolled back, and then stays quiet", async () => {
    vi.mocked(chargeUsage)
      .mockRejectedValueOnce(rolledBack())
      .mockResolvedValueOnce(null);

    await run();

    expect(chargeUsage).toHaveBeenCalledTimes(2);
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("alerts after the one retry also fails", async () => {
    vi.mocked(chargeUsage).mockRejectedValue(rolledBack());

    await run();

    expect(chargeUsage).toHaveBeenCalledTimes(2);
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "chat-charge-failed",
        details: expect.objectContaining({
          userId: "user-1",
          chatId: "chat-1",
          modelId: "model-1",
          usdCost: 0.25,
          label: "chat usage",
          attempts: 2,
          sqlState: "40P01",
        }),
      })
    );
  });

  it("does not retry an ambiguous failure, and says to check first", async () => {
    vi.mocked(chargeUsage).mockRejectedValue(new Error("connection lost"));

    await run();

    expect(chargeUsage).toHaveBeenCalledOnce();
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("Сначала проверьте"),
      })
    );
    expect(console.error).toHaveBeenCalledWith(
      "[chat-charge] failed to charge",
      expect.objectContaining({ userId: "user-1", attempt: 1 })
    );
  });

  it("logs a charge that wrote nothing", async () => {
    vi.mocked(chargeUsage).mockResolvedValue(null);

    await run();

    expect(console.warn).toHaveBeenCalledWith(
      "[chat-charge] nothing was charged",
      expect.objectContaining({ usdCost: 0.25 })
    );
  });

  it("makes two lost charges of one price in one chat two alerts", async () => {
    vi.mocked(chargeUsage).mockRejectedValue(new Error("connection lost"));

    await run();
    await run();

    const [first, second] = vi
      .mocked(scheduleOpsAlert)
      .mock.calls.map(([alert]) => alert.dedupeId);
    expect(first).not.toBe(second);
  });
});
