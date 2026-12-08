import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { API_USAGE_MARKUP } from "@/lib/billing/constants";
import { chargeUsage } from "@/server/modules/billing/balance";
import {
  DEFAULT_LOOKUP_SCHEDULE,
  settleApiRequest,
} from "@/server/modules/public-api/charge-api-usage";

vi.mock("@/server/modules/billing/balance", () => ({ chargeUsage: vi.fn() }));
vi.mock("@/server/db/connection", () => ({ db: {} }));

const chargeUsageMock = vi.mocked(chargeUsage);

const BASE = {
  userId: "user-1",
  apiKeyId: "key-1",
  modelId: "sonnet-5.5",
  generationId: "gen_abc" as string | null,
  fallbackUsd: 0.5,
};

/** A fake clock whose `sleep` advances it, and records the events in order. */
const buildFakeTime = (events: string[]) => {
  let currentMs = 0;

  return {
    nowMs: () => currentMs,
    sleep: (ms: number) => {
      currentMs += ms;
      events.push(`sleep ${ms}`);

      return Promise.resolve();
    },
    setNow: (ms: number) => {
      currentMs = ms;
    },
  };
};

describe("settleApiRequest", () => {
  const events: string[] = [];
  const release = vi.fn(() => {
    events.push("release");

    return Promise.resolve();
  });
  const lookupGeneration = vi.fn();

  beforeEach(() => {
    events.length = 0;
    chargeUsageMock.mockReset();
    chargeUsageMock.mockImplementation(() => {
      events.push("charge");

      return Promise.resolve({
        amount: 321,
        subscriptionBalanceAfter: 0,
        topupBalanceAfter: 0,
        transactionId: "t",
      });
    });
    release.mockClear();
    lookupGeneration.mockReset();
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const settle = (
    overrides: Partial<Parameters<typeof settleApiRequest>[0]> = {}
  ) => {
    const time = buildFakeTime(events);

    return settleApiRequest({
      ...BASE,
      costUsd: null,
      gateway: { lookupGeneration },
      holds: { release },
      sleep: time.sleep,
      nowMs: time.nowMs,
      ...overrides,
    });
  };

  it("charges the known cost at the API markup with the generation as reference", async () => {
    // Act
    const result = await settle({ costUsd: 0.01 });

    // Assert
    expect(chargeUsageMock).toHaveBeenCalledWith({
      userId: "user-1",
      usdCost: 0.01,
      modelId: "sonnet-5.5",
      apiKeyId: "key-1",
      markup: API_USAGE_MARKUP,
      reference: { type: "gateway_generation", id: "gen_abc" },
    });
    expect(result).toEqual({
      usdCharged: 0.01,
      chargedMinor: 321,
      isEstimateCharged: false,
    });
    expect(lookupGeneration).not.toHaveBeenCalled();
  });

  it("sends no reference when there is no generation id", async () => {
    // Act
    await settle({ costUsd: 0.01, generationId: null });

    // Assert
    expect(chargeUsageMock.mock.calls[0][0].reference).toBeUndefined();
  });

  it("charges nothing for a cost of zero but still releases", async () => {
    // Act
    const result = await settle({ costUsd: 0 });

    // Assert
    expect(chargeUsageMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      usdCharged: 0,
      chargedMinor: null,
      isEstimateCharged: false,
    });
    expect(release).toHaveBeenCalledOnce();
  });

  it("looks the cost up first after 8 s, then every 4 s", async () => {
    // Arrange
    lookupGeneration
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ costUsd: 0.02 });

    // Act
    const result = await settle();

    // Assert
    expect(events).toEqual([
      "sleep 8000",
      "sleep 4000",
      "sleep 4000",
      "charge",
      "release",
    ]);
    expect(lookupGeneration).toHaveBeenCalledTimes(3);
    expect(lookupGeneration).toHaveBeenCalledWith("gen_abc");
    expect(chargeUsageMock.mock.calls[0][0].usdCost).toBe(0.02);
    expect(result.isEstimateCharged).toBe(false);
  });

  it("treats a failing lookup like a missing record and keeps polling", async () => {
    // Arrange
    lookupGeneration
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ costUsd: 0.03 });

    // Act
    await settle();

    // Assert
    expect(chargeUsageMock.mock.calls[0][0].usdCost).toBe(0.03);
  });

  it("gives up 40 s after the start and charges the estimate, logging it", async () => {
    // Arrange
    lookupGeneration.mockResolvedValue(null);

    // Act
    const result = await settle();

    // Assert: tries at 8, 12, ..., 40 seconds.
    expect(lookupGeneration).toHaveBeenCalledTimes(9);
    expect(events.filter((event) => event.startsWith("sleep")).length).toBe(9);
    expect(result).toEqual({
      usdCharged: 0.5,
      chargedMinor: 321,
      isEstimateCharged: true,
    });
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      {
        apiKeyId: "key-1",
        userId: "user-1",
        modelId: "sonnet-5.5",
        generationId: "gen_abc",
        fallbackUsd: 0.5,
      }
    );
  });

  it("uses the schedule it is given", async () => {
    // Arrange
    lookupGeneration.mockResolvedValue(null);

    // Act
    await settle({
      schedule: { firstDelayMs: 10, intervalMs: 10, giveUpAfterMs: 35 },
    });

    // Assert
    expect(lookupGeneration).toHaveBeenCalledTimes(3);
    expect(DEFAULT_LOOKUP_SCHEDULE.giveUpAfterMs).toBe(40_000);
  });

  it("charges the estimate at once when there is nothing to look up", async () => {
    // Act
    const result = await settle({ generationId: null });

    // Assert
    expect(lookupGeneration).not.toHaveBeenCalled();
    expect(events).toEqual(["charge", "release"]);
    expect(result.isEstimateCharged).toBe(true);
    expect(chargeUsageMock.mock.calls[0][0].usdCost).toBe(0.5);
  });

  it("never throws when the charge fails, logs with ids and releases", async () => {
    // Arrange
    chargeUsageMock.mockRejectedValueOnce(new Error("db down"));

    // Act
    const result = await settle({ costUsd: 0.01 });

    // Assert
    expect(result).toEqual({
      usdCharged: 0,
      chargedMinor: null,
      isEstimateCharged: false,
    });
    expect(console.error).toHaveBeenCalledWith("[public-api] charge failed", {
      apiKeyId: "key-1",
      userId: "user-1",
      modelId: "sonnet-5.5",
      generationId: "gen_abc",
      usdCost: 0.01,
      error: "Error: db down",
    });
    expect(release).toHaveBeenCalledOnce();
  });

  it("releases after the charge attempt, never before", async () => {
    // Act
    await settle({ costUsd: 0.01 });

    // Assert
    expect(events).toEqual(["charge", "release"]);
  });
});
