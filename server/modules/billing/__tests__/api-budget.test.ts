import { beforeEach, describe, expect, it, vi } from "vitest";

import { API_USAGE_MARKUP } from "@/lib/billing/constants";
import { usdToMinorUnits } from "@/lib/billing/money";

const { getBalanceMock, getCurrencyPricingMock, sumApiKeySpendSinceMock } =
  vi.hoisted(() => ({
    getBalanceMock: vi.fn(),
    getCurrencyPricingMock: vi.fn(),
    sumApiKeySpendSinceMock: vi.fn(),
  }));

vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/billing/balance", () => ({
  getBalance: getBalanceMock,
}));
vi.mock("@/server/modules/billing/fx", () => ({
  getCurrencyPricing: getCurrencyPricingMock,
}));
vi.mock("@/server/modules/billing/queries/sum-api-key-spend", () => ({
  sumApiKeySpendSince: sumApiKeySpendSinceMock,
}));

import { createApiBudgetReserver } from "../api-budget";
import {
  createApiBudgetHoldStore,
  createMemoryHoldBackend,
} from "../api-budget-holds";

const TTL_PATTERN = /ttlMs/;
const WANTED_USD_PATTERN = /wantedUsd/;
const MINIMUM_USD_PATTERN = /minimumUsd/;
const USER_ID = "user-1";
const KEY_ID = "key-1";
const RUB_PRICING = { minorUnits: 2, fxRate: 100 };
const NOW = new Date("2026-12-08T10:00:00Z");

const buildReserver = () => {
  const holdStore = createApiBudgetHoldStore({
    backend: createMemoryHoldBackend(),
  });
  return createApiBudgetReserver({ holdStore: () => holdStore });
};

const baseInput = {
  userId: USER_ID,
  apiKeyId: KEY_ID,
  keySpendLimitMinor: null,
  wantedUsd: 1,
  minimumUsd: 0.01,
  ttlMs: 600_000,
  now: NOW,
};

describe("reserveApiBudget", () => {
  beforeEach(() => {
    getBalanceMock.mockReset();
    getCurrencyPricingMock.mockReset();
    sumApiKeySpendSinceMock.mockReset();
    getBalanceMock.mockResolvedValue({
      currencyCode: "RUB",
      subscriptionAmount: 0,
      topupAmount: 50_000,
      total: 50_000,
    });
    getCurrencyPricingMock.mockResolvedValue(RUB_PRICING);
    sumApiKeySpendSinceMock.mockResolvedValue(new Map([[KEY_ID, 0]]));
  });

  it("reserves the wanted cost at the API markup", async () => {
    // Arrange: $1 × 100 × 1.5 = 15 000 kopecks of 50 000.
    const reserver = buildReserver();

    // Act
    const result = await reserver.reserve(baseInput);

    // Assert
    expect(result.kind).toBe("reserved");
    if (result.kind !== "reserved") {
      return;
    }
    expect(result.reservation.heldMinor).toBe(15_000);
    expect(result.reservation.currencyCode).toBe("RUB");
    expect(result.reservation.budgetUsd).toBeCloseTo(1, 8);
    expect(result.reservation.budgetUsd).toBeLessThanOrEqual(1);
  });

  it("answers no_balance for an account without a balance row", async () => {
    getBalanceMock.mockResolvedValue(null);

    const result = await buildReserver().reserve(baseInput);

    expect(result).toEqual({ kind: "no_balance" });
  });

  it("answers pricing_unavailable when no FX rate is cached", async () => {
    getCurrencyPricingMock.mockResolvedValue({ minorUnits: 2, fxRate: null });

    const result = await buildReserver().reserve(baseInput);

    expect(result).toEqual({ kind: "pricing_unavailable" });
  });

  it("holds what the balance allows when it covers the minimum but not the wanted cost", async () => {
    // Arrange: wanted $10 = 150 000 kopecks, balance 50 000, minimum $0.01.
    const reserver = buildReserver();

    // Act
    const result = await reserver.reserve({ ...baseInput, wantedUsd: 10 });

    // Assert
    expect(result.kind).toBe("reserved");
    if (result.kind === "reserved") {
      expect(result.reservation.heldMinor).toBe(50_000);
      expect(
        usdToMinorUnits({
          usdCost: result.reservation.budgetUsd,
          ...RUB_PRICING,
          fxRate: 100,
          markup: API_USAGE_MARKUP,
        })
      ).toBeLessThanOrEqual(50_000);
    }
  });

  it("answers insufficient_balance when the free balance is below the minimum", async () => {
    // Arrange: minimum $1 = 15 000 kopecks against 10 000 in the account.
    getBalanceMock.mockResolvedValue({
      currencyCode: "RUB",
      subscriptionAmount: 0,
      topupAmount: 10_000,
      total: 10_000,
    });

    // Act
    const result = await buildReserver().reserve({
      ...baseInput,
      minimumUsd: 1,
    });

    // Assert
    expect(result).toEqual({
      kind: "insufficient_balance",
      availableMinor: 10_000,
      requiredMinor: 15_000,
      currencyCode: "RUB",
    });
  });

  it("counts the running requests' holds against the next one", async () => {
    const reserver = buildReserver();
    await reserver.reserve({ ...baseInput, wantedUsd: 3 });

    const second = await reserver.reserve({ ...baseInput, minimumUsd: 1 });

    // 3 USD = 45 000 held; 5 000 left, below the 15 000 minimum.
    expect(second).toEqual({
      kind: "insufficient_balance",
      availableMinor: 5000,
      requiredMinor: 15_000,
      currencyCode: "RUB",
    });
  });

  it("frees the held amount on release", async () => {
    const reserver = buildReserver();
    const first = await reserver.reserve({ ...baseInput, wantedUsd: 3 });
    if (first.kind === "reserved") {
      await first.reservation.release();
    }

    const second = await reserver.reserve({ ...baseInput, wantedUsd: 3 });

    expect(second.kind).toBe("reserved");
  });

  it("raises a wanted cost below the minimum up to the minimum", async () => {
    const result = await buildReserver().reserve({
      ...baseInput,
      wantedUsd: 0.001,
      minimumUsd: 0.1,
    });

    // 0.1 × 100 × 1.5 = 15 RUB = 1 500 kopecks.
    expect(result.kind === "reserved" && result.reservation.heldMinor).toBe(
      1500
    );
  });

  it("holds at least one minor unit when the minimum is zero", async () => {
    const result = await buildReserver().reserve({
      ...baseInput,
      wantedUsd: 0,
      minimumUsd: 0,
    });

    expect(result.kind === "reserved" && result.reservation.heldMinor).toBe(1);
  });

  it("refuses a key whose monthly limit is already spent, without touching holds", async () => {
    // Arrange
    sumApiKeySpendSinceMock.mockResolvedValue(new Map([[KEY_ID, 20_000]]));

    // Act
    const result = await buildReserver().reserve({
      ...baseInput,
      keySpendLimitMinor: 20_000,
    });

    // Assert
    expect(result).toEqual({
      kind: "key_limit_reached",
      limitMinor: 20_000,
      spentMinor: 20_000,
      currencyCode: "RUB",
    });
  });

  it("reads the key's spend since the start of the Moscow month", async () => {
    await buildReserver().reserve({ ...baseInput, keySpendLimitMinor: 99_999 });

    expect(sumApiKeySpendSinceMock).toHaveBeenCalledWith({
      keyIds: [KEY_ID],
      since: new Date("2026-11-30T21:00:00Z"),
    });
  });

  it("does not read the key's spend when the key has no limit", async () => {
    await buildReserver().reserve(baseInput);

    expect(sumApiKeySpendSinceMock).not.toHaveBeenCalled();
  });

  it("limits the hold to what the key may still spend", async () => {
    sumApiKeySpendSinceMock.mockResolvedValue(new Map([[KEY_ID, 18_000]]));

    const result = await buildReserver().reserve({
      ...baseInput,
      wantedUsd: 10,
      keySpendLimitMinor: 20_000,
    });

    expect(result.kind === "reserved" && result.reservation.heldMinor).toBe(
      2000
    );
  });

  it("answers key_limit_reached when the key's remainder is below the minimum", async () => {
    sumApiKeySpendSinceMock.mockResolvedValue(new Map([[KEY_ID, 19_000]]));

    const result = await buildReserver().reserve({
      ...baseInput,
      minimumUsd: 1,
      keySpendLimitMinor: 20_000,
    });

    // 1 000 left of 20 000, 15 000 needed: spent plus holds is 19 000.
    expect(result).toEqual({
      kind: "key_limit_reached",
      limitMinor: 20_000,
      spentMinor: 19_000,
      currencyCode: "RUB",
    });
  });

  it("throws for a negative or non-finite amount", async () => {
    const reserver = buildReserver();

    await expect(
      reserver.reserve({ ...baseInput, wantedUsd: -1 })
    ).rejects.toThrow(WANTED_USD_PATTERN);
    await expect(
      reserver.reserve({ ...baseInput, minimumUsd: Number.NaN })
    ).rejects.toThrow(MINIMUM_USD_PATTERN);
    await expect(
      reserver.reserve({ ...baseInput, wantedUsd: Number.POSITIVE_INFINITY })
    ).rejects.toThrow(WANTED_USD_PATTERN);
  });

  it("never lets the budget in USD be charged above the hold, over a range of values", async () => {
    const fxRates = [0.0123, 7.31, 89.4567, 91.123_456_78];
    const wantedUsdValues = [0.000_03, 0.0071, 0.5, 3.33, 41.7];

    for (const fxRate of fxRates) {
      for (const wantedUsd of wantedUsdValues) {
        getCurrencyPricingMock.mockResolvedValue({ minorUnits: 2, fxRate });
        const result = await buildReserver().reserve({
          ...baseInput,
          wantedUsd,
          minimumUsd: 0,
        });
        if (result.kind !== "reserved") {
          throw new Error(`Expected a reservation for ${fxRate}/${wantedUsd}`);
        }
        const { budgetUsd, heldMinor } = result.reservation;

        expect(
          usdToMinorUnits({
            usdCost: budgetUsd,
            fxRate,
            minorUnits: 2,
            markup: API_USAGE_MARKUP,
          })
        ).toBeLessThanOrEqual(heldMinor);
      }
    }
  });
});

const balanceOf = (total: number) => ({
  currencyCode: "RUB",
  subscriptionAmount: 0,
  topupAmount: total,
  total,
});

describe("reserveApiBudget re-reading after the hold", () => {
  // One shared store, so a test can probe what is still held at the end.
  const holdStore = () =>
    createApiBudgetHoldStore({ backend: createMemoryHoldBackend() });

  /** How much of the balance a fresh request can still hold. */
  const probeFreeMinor = async (
    reserver: ReturnType<typeof createApiBudgetReserver>
  ): Promise<number> => {
    getBalanceMock.mockReset();
    getBalanceMock.mockResolvedValue(balanceOf(50_000));
    const probe = await reserver.reserve({ ...baseInput, wantedUsd: 100 });
    return probe.kind === "reserved" ? probe.reservation.heldMinor : 0;
  };

  beforeEach(() => {
    getBalanceMock.mockReset();
    getCurrencyPricingMock.mockReset();
    sumApiKeySpendSinceMock.mockReset();
    getCurrencyPricingMock.mockResolvedValue(RUB_PRICING);
    sumApiKeySpendSinceMock.mockResolvedValue(new Map([[KEY_ID, 0]]));
  });

  it("reserves on the first attempt when the re-read is equal", async () => {
    // Arrange
    getBalanceMock.mockResolvedValue(balanceOf(50_000));
    const reserver = createApiBudgetReserver({ holdStore });

    // Act
    const result = await reserver.reserve(baseInput);

    // Assert: one read before the hold and one after.
    expect(result.kind).toBe("reserved");
    expect(getBalanceMock).toHaveBeenCalledTimes(2);
  });

  it("accepts a higher balance on the re-read without a retry", async () => {
    getBalanceMock
      .mockResolvedValueOnce(balanceOf(50_000))
      .mockResolvedValueOnce(balanceOf(80_000));

    const result = await buildReserver().reserve(baseInput);

    expect(result.kind).toBe("reserved");
    expect(getBalanceMock).toHaveBeenCalledTimes(2);
  });

  it("releases the hold and retries with fresh numbers when the balance dropped", async () => {
    // Arrange: 50 000 is read, another request is charged 30 000 before the
    // re-read, and the second attempt sees 20 000.
    getBalanceMock
      .mockResolvedValueOnce(balanceOf(50_000))
      .mockResolvedValueOnce(balanceOf(20_000))
      .mockResolvedValue(balanceOf(20_000));
    const store = holdStore();
    const reserver = createApiBudgetReserver({ holdStore: () => store });

    // Act
    const result = await reserver.reserve({ ...baseInput, wantedUsd: 10 });

    // Assert: the first hold (50 000) was released, the second is within 20 000.
    expect(result.kind === "reserved" && result.reservation.heldMinor).toBe(
      20_000
    );
  });

  it("retries when the key's spend rose between the read and the re-read", async () => {
    // Arrange: limit 40 000; spend reads 0, then 15 000 on the re-read.
    getBalanceMock.mockResolvedValue(balanceOf(50_000));
    sumApiKeySpendSinceMock
      .mockResolvedValueOnce(new Map([[KEY_ID, 0]]))
      .mockResolvedValueOnce(new Map([[KEY_ID, 15_000]]))
      .mockResolvedValue(new Map([[KEY_ID, 15_000]]));

    // Act
    const result = await buildReserver().reserve({
      ...baseInput,
      wantedUsd: 10,
      keySpendLimitMinor: 40_000,
    });

    // Assert: the retry held only what the key had left.
    expect(result.kind === "reserved" && result.reservation.heldMinor).toBe(
      25_000
    );
  });

  it("answers contended after three invalidated attempts and leaves no hold", async () => {
    // Arrange: reads come as (read, re-read) pairs; each re-read is lower.
    const reads = [50_000, 49_000, 48_000, 47_000, 46_000, 45_000];
    for (const value of reads) {
      getBalanceMock.mockResolvedValueOnce(balanceOf(value));
    }
    const store = holdStore();
    const reserver = createApiBudgetReserver({ holdStore: () => store });

    // Act
    const result = await reserver.reserve(baseInput);

    // Assert
    expect(result).toEqual({ kind: "contended" });
    expect(getBalanceMock).toHaveBeenCalledTimes(6);
    expect(await probeFreeMinor(reserver)).toBe(50_000);
  });

  it("answers insufficient_balance when the balance fell below the minimum on the retry", async () => {
    // Arrange: 50 000 read, 50 read after the hold, 50 on the retry; the
    // minimum is $0.01 = 150 kopecks.
    getBalanceMock
      .mockResolvedValueOnce(balanceOf(50_000))
      .mockResolvedValueOnce(balanceOf(50))
      .mockResolvedValue(balanceOf(50));
    const store = holdStore();
    const reserver = createApiBudgetReserver({ holdStore: () => store });

    // Act
    const result = await reserver.reserve(baseInput);

    // Assert
    expect(result).toEqual({
      kind: "insufficient_balance",
      availableMinor: 50,
      requiredMinor: 150,
      currencyCode: "RUB",
    });
    expect(await probeFreeMinor(reserver)).toBe(50_000);
  });

  it("releases the hold when the re-read itself fails", async () => {
    getBalanceMock
      .mockResolvedValueOnce(balanceOf(50_000))
      .mockRejectedValueOnce(new Error("db down"));
    const store = holdStore();
    const reserver = createApiBudgetReserver({ holdStore: () => store });

    await expect(reserver.reserve(baseInput)).rejects.toThrow("db down");

    expect(await probeFreeMinor(reserver)).toBe(50_000);
  });

  it("answers unavailable when the hold store fails", async () => {
    getBalanceMock.mockResolvedValue(balanceOf(50_000));
    const logError = vi.spyOn(console, "error").mockImplementation(vi.fn());
    const failingStore = createApiBudgetHoldStore({
      backend: {
        reserve: () => Promise.reject(new Error("redis down")),
        release: () => Promise.resolve(),
      },
    });

    const result = await createApiBudgetReserver({
      holdStore: () => failingStore,
    }).reserve(baseInput);

    expect(result).toEqual({ kind: "unavailable" });
    logError.mockRestore();
  });

  it("throws for a ttl that is not a positive integer", async () => {
    getBalanceMock.mockResolvedValue(balanceOf(50_000));
    const reserver = buildReserver();

    for (const ttlMs of [0, -1, 1.5, Number.NaN]) {
      await expect(reserver.reserve({ ...baseInput, ttlMs })).rejects.toThrow(
        TTL_PATTERN
      );
    }
  });
});
