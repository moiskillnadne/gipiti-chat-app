import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  API_DEBT_LIMIT_MAJOR_UNITS,
  API_USAGE_MARKUP,
} from "@/lib/billing/constants";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { chargeUsage } from "@/server/modules/billing/balance";
import {
  DEFAULT_LOOKUP_SCHEDULE,
  settleApiRequest,
} from "@/server/modules/public-api/charge-api-usage";
import { mayTakeApiDebt } from "@/server/modules/subscription/may-take-api-debt";

vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({ chargeUsage: vi.fn() }));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/subscription/may-take-api-debt", () => ({
  mayTakeApiDebt: vi.fn(),
}));

const chargeUsageMock = vi.mocked(chargeUsage);
const mayTakeApiDebtMock = vi.mocked(mayTakeApiDebt);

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

  it("makes each lost charge without a generation id its own alert", async () => {
    chargeUsageMock.mockRejectedValue(new Error("connection lost"));
    vi.mocked(scheduleOpsAlert).mockClear();
    const input = {
      ...BASE,
      generationId: null,
      costUsd: 0.1,
      gateway: { lookupGeneration },
      holds: { release },
    };

    await settleApiRequest(input);
    await settleApiRequest(input);

    const [first, second] = vi
      .mocked(scheduleOpsAlert)
      .mock.calls.map(([alert]) => alert.dedupeId);
    expect(first).not.toBe(second);
  });

  beforeEach(() => {
    events.length = 0;
    chargeUsageMock.mockReset();
    mayTakeApiDebtMock.mockReset();
    mayTakeApiDebtMock.mockResolvedValue(false);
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
        reason: "cost_not_found",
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
    chargeUsageMock.mockRejectedValue(new Error("db down"));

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

  it("logs the reason when the budget is charged for a timeout", async () => {
    // Act
    const result = await settle({
      generationId: null,
      estimateReason: "timeout",
    });

    // Assert
    expect(result.isEstimateCharged).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      expect.objectContaining({ reason: "timeout", fallbackUsd: 0.5 })
    );
  });

  it("warns about a zero cost for a model the catalog prices", async () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    const result = await settle({ costUsd: 0, isModelPriced: true });

    // Assert
    expect(chargeUsageMock).not.toHaveBeenCalled();
    expect(result.usdCharged).toBe(0);
    expect(warn).toHaveBeenCalledWith(
      "[public-api] zero cost for a priced model",
      {
        apiKeyId: "key-1",
        userId: "user-1",
        modelId: "sonnet-5.5",
        generationId: "gen_abc",
      }
    );
  });

  it("does not warn about a zero cost for a free model", async () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    await settle({ costUsd: 0, isModelPriced: false });

    // Assert
    expect(warn).not.toHaveBeenCalled();
  });

  it("charges without a reference when the generation id is too long", async () => {
    // Arrange
    const longId = `gen_${"x".repeat(200)}`;

    // Act
    const result = await settle({ costUsd: 0.01, generationId: longId });

    // Assert
    expect(chargeUsageMock.mock.calls[0][0].reference).toBeUndefined();
    expect(result.chargedMinor).toBe(321);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] generation id too long for a reference",
      expect.objectContaining({ apiKeyId: "key-1", length: longId.length })
    );
  });

  it("keeps a reference of exactly 128 characters", async () => {
    // Arrange
    const edgeId = "g".repeat(128);

    // Act
    await settle({ costUsd: 0.01, generationId: edgeId });

    // Assert
    expect(chargeUsageMock.mock.calls[0][0].reference).toEqual({
      type: "gateway_generation",
      id: edgeId,
    });
  });

  it("treats a unique violation on the reference as already charged", async () => {
    // Arrange
    const info = vi.spyOn(console, "info").mockReturnValue(undefined);
    const violation = new Error("insert failed", {
      cause: Object.assign(new Error("duplicate key"), {
        code: "23505",
        constraint_name: "transaction_generation_reference_unique_idx",
      }),
    });
    chargeUsageMock.mockRejectedValueOnce(violation);

    // Act
    const result = await settle({ costUsd: 0.01 });

    // Assert
    expect(chargeUsageMock).toHaveBeenCalledOnce();
    expect(result).toEqual({
      usdCharged: 0.01,
      chargedMinor: null,
      isEstimateCharged: false,
    });
    expect(info).toHaveBeenCalledWith(
      "[public-api] generation already charged",
      expect.objectContaining({ generationId: "gen_abc" })
    );
    expect(console.error).not.toHaveBeenCalledWith(
      "[public-api] charge failed",
      expect.anything()
    );
  });

  it("retries once after 500 ms when the charge throws, and succeeds", async () => {
    // Arrange
    chargeUsageMock
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValueOnce({
        amount: 77,
        subscriptionBalanceAfter: 0,
        topupBalanceAfter: 0,
        transactionId: "t2",
      } as never);

    // Act
    const result = await settle({ costUsd: 0.01 });

    // Assert
    expect(chargeUsageMock).toHaveBeenCalledTimes(2);
    expect(events).toContain("sleep 500");
    expect(result.chargedMinor).toBe(77);
    expect(release).toHaveBeenCalledOnce();
  });

  it("does not retry more than once", async () => {
    // Arrange
    chargeUsageMock.mockRejectedValue(new Error("db down"));

    // Act
    await settle({ costUsd: 0.01 });

    // Assert
    expect(chargeUsageMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["no generation id", { generationId: null }],
    [
      "an id too long for the column",
      { generationId: `gen_${"x".repeat(200)}` },
    ],
  ])(
    "does not retry a charge without a reference (%s)",
    async (_name, input) => {
      // Arrange
      chargeUsageMock.mockRejectedValue(new Error("db down"));

      // Act
      const result = await settle({ costUsd: 0.01, ...input });

      // Assert
      expect(chargeUsageMock).toHaveBeenCalledOnce();
      expect(events).not.toContain("sleep 500");
      expect(result.chargedMinor).toBeNull();
      expect(console.error).toHaveBeenCalledWith(
        "[public-api] charge failed",
        expect.objectContaining({ apiKeyId: "key-1" })
      );
      expect(release).toHaveBeenCalledOnce();
    }
  );

  it("does not retry a budget charge that has no id to look up", async () => {
    // Arrange
    chargeUsageMock.mockRejectedValue(new Error("db down"));

    // Act
    const result = await settle({
      generationId: null,
      estimateReason: "timeout",
    });

    // Assert
    expect(result.isEstimateCharged).toBe(true);
    expect(chargeUsageMock).toHaveBeenCalledOnce();
  });

  it("treats a unique violation of another index as an ordinary failure", async () => {
    // Arrange
    const other = new Error("insert failed", {
      cause: Object.assign(new Error("duplicate key"), {
        code: "23505",
        constraint_name: "some_other_unique_idx",
      }),
    });
    chargeUsageMock.mockRejectedValue(other);

    // Act
    const result = await settle({ costUsd: 0.01 });

    // Assert: retried like any failure, then logged as lost.
    expect(chargeUsageMock).toHaveBeenCalledTimes(2);
    expect(result.chargedMinor).toBeNull();
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charge failed",
      expect.anything()
    );
  });

  it("warns once when the real cost in minor units is above the hold", async () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    await settle({ costUsd: 0.01, heldMinor: 100 });

    // Assert
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith("[public-api] cost above the hold", {
      apiKeyId: "key-1",
      userId: "user-1",
      modelId: "sonnet-5.5",
      heldMinor: 100,
      costMinor: 321,
    });
  });

  it("does not warn when the cost fits the hold", async () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    await settle({ costUsd: 0.01, heldMinor: 321 });

    // Assert
    expect(warn).not.toHaveBeenCalled();
  });

  const serverError = (code: string): Error =>
    Object.assign(new Error("server said no"), {
      name: "PostgresError",
      severity: "ERROR",
      code,
    });

  it("retries a charge without a reference when the server rolled it back", async () => {
    // Arrange
    chargeUsageMock
      .mockRejectedValueOnce(
        new Error("failed", { cause: serverError("40P01") })
      )
      .mockResolvedValueOnce({
        amount: 55,
        subscriptionBalanceAfter: 0,
        topupBalanceAfter: 0,
        transactionId: "t3",
      } as never);

    // Act
    const result = await settle({
      generationId: null,
      estimateReason: "timeout",
    });

    // Assert
    expect(chargeUsageMock).toHaveBeenCalledTimes(2);
    expect(events).toContain("sleep 500");
    expect(result.chargedMinor).toBe(55);
  });

  it("does not retry a charge without a reference after an ambiguous failure", async () => {
    // Arrange
    chargeUsageMock.mockRejectedValue(
      Object.assign(new Error("write EPIPE"), { code: "EPIPE" })
    );

    // Act
    await settle({ generationId: null });

    // Assert
    expect(chargeUsageMock).toHaveBeenCalledOnce();
  });

  it("does not warn about the hold when the reserved budget itself was charged", async () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    const result = await settle({ generationId: null, heldMinor: 100 });

    // Assert
    expect(result.isEstimateCharged).toBe(true);
    expect(warn).not.toHaveBeenCalledWith(
      "[public-api] cost above the hold",
      expect.anything()
    );
  });

  it("releases after the charge attempt, never before", async () => {
    // Act
    await settle({ costUsd: 0.01 });

    // Assert
    expect(events).toEqual(["charge", "release"]);
  });

  describe("debt", () => {
    it("passes the debt limit when the account may take debt", async () => {
      // Arrange
      mayTakeApiDebtMock.mockResolvedValue(true);

      // Act
      await settle({ costUsd: 0.01 });

      // Assert
      expect(chargeUsageMock.mock.calls[0][0].debtLimitMajorUnits).toBe(
        API_DEBT_LIMIT_MAJOR_UNITS
      );
    });

    it("passes no limit when the account may not take debt", async () => {
      // Act
      await settle({ costUsd: 0.01 });

      // Assert
      expect(chargeUsageMock.mock.calls[0][0]).not.toHaveProperty(
        "debtLimitMajorUnits"
      );
    });

    it("passes the limit when the estimate is charged", async () => {
      // Arrange
      mayTakeApiDebtMock.mockResolvedValue(true);

      // Act
      await settle({ generationId: null });

      // Assert
      expect(chargeUsageMock.mock.calls[0][0].debtLimitMajorUnits).toBe(
        API_DEBT_LIMIT_MAJOR_UNITS
      );
    });

    it("charges without debt, and still charges, when the read fails", async () => {
      // Arrange
      mayTakeApiDebtMock.mockRejectedValue(new Error("db down"));

      // Act
      const result = await settle({ costUsd: 0.01 });

      // Assert
      expect(result.chargedMinor).toBe(321);
      expect(chargeUsageMock.mock.calls[0][0]).not.toHaveProperty(
        "debtLimitMajorUnits"
      );
      expect(console.error).toHaveBeenCalledWith(
        "[public-api] could not read the debt permission",
        expect.objectContaining({ userId: "user-1", error: "Error: db down" })
      );
    });

    it("reads the permission once and uses it again on the retry", async () => {
      // Arrange
      mayTakeApiDebtMock.mockResolvedValue(true);
      chargeUsageMock
        .mockRejectedValueOnce(new Error("connection reset"))
        .mockResolvedValueOnce({
          amount: 77,
          subscriptionBalanceAfter: 0,
          topupBalanceAfter: 0,
          transactionId: "t2",
        } as never);

      // Act
      await settle({ costUsd: 0.01 });

      // Assert
      expect(mayTakeApiDebtMock).toHaveBeenCalledOnce();
      expect(
        chargeUsageMock.mock.calls.map(([args]) => args.debtLimitMajorUnits)
      ).toEqual([API_DEBT_LIMIT_MAJOR_UNITS, API_DEBT_LIMIT_MAJOR_UNITS]);
    });
  });
});
