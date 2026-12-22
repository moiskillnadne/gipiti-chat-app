import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { API_USAGE_MARKUP, USAGE_MARKUP } from "@/lib/billing/constants";
import { db } from "@/server/db/connection";
import { apiKey, transaction } from "@/server/db/schema";
import { createApiBudgetReserver } from "@/server/modules/billing/api-budget";
import {
  createApiBudgetHoldStore,
  createMemoryHoldBackend,
} from "@/server/modules/billing/api-budget-holds";
import { chargeUsage } from "@/server/modules/billing/balance";
import { sumApiKeySpendSince } from "@/server/modules/billing/queries/sum-api-key-spend";
import {
  closeDatabaseConnection,
  readBalance,
  readTransactions,
  resetMoneyTables,
  seedCurrency,
  seedFxRate,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

/** 100 RUB per USD: $1 of provider cost is 15 000 kopecks at the API markup. */
const RUB_PER_USD = 100;
const MINOR_PER_USD_AT_API_MARKUP = 15_000;
const HOLD_TTL_MS = 600_000;

const seedApiKey = async (userId: string): Promise<string> => {
  const [row] = await db
    .insert(apiKey)
    .values({
      userId,
      name: "integration",
      keyHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      keyPrefix: "sk-gipiti-abcd",
      keyLast4: "wxyz",
    })
    .returning({ id: apiKey.id });
  return row.id;
};

const chargeThroughKey = (
  userId: string,
  apiKeyId: string,
  usdCost: number
): ReturnType<typeof chargeUsage> =>
  chargeUsage({ userId, usdCost, apiKeyId, markup: API_USAGE_MARKUP });

beforeEach(async () => {
  await resetMoneyTables();
  await seedCurrency();
  await seedFxRate(RUB_PER_USD);
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("a charge through an API key", () => {
  it("records the key, the 1.5 markup and the amount priced with it", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ topupAmount: 100_000 });
    const keyId = await seedApiKey(userId);

    // Act
    await chargeThroughKey(userId, keyId, 1);

    // Assert
    const [debit] = await readTransactions(userId);
    expect(debit).toMatchObject({
      type: "usage_debit",
      amount: -MINOR_PER_USD_AT_API_MARKUP,
      apiKeyId: keyId,
    });
    expect(Number(debit.markup)).toBe(API_USAGE_MARKUP);
    expect((await readBalance(userId)).topupAmount).toBe(
      100_000 - MINOR_PER_USD_AT_API_MARKUP
    );
  });

  it("leaves the key column empty and the chat markup for a chat charge", async () => {
    const userId = await seedUserWithBalance({ topupAmount: 100_000 });

    await chargeUsage({ userId, usdCost: 1 });

    const [debit] = await readTransactions(userId);
    expect(debit.apiKeyId).toBeNull();
    expect(Number(debit.markup)).toBe(USAGE_MARKUP);
    expect(debit.amount).toBe(-15_000);
  });

  it("keeps the transaction and clears its key when the key row is deleted", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ topupAmount: 100_000 });
    const keyId = await seedApiKey(userId);
    await chargeThroughKey(userId, keyId, 1);

    // Act
    await db.delete(apiKey).where(eq(apiKey.id, keyId));

    // Assert
    const remaining = await db
      .select()
      .from(transaction)
      .where(eq(transaction.userId, userId));
    expect(remaining).toHaveLength(1);
    expect(remaining[0].apiKeyId).toBeNull();
    expect(remaining[0].amount).toBe(-MINOR_PER_USD_AT_API_MARKUP);
  });
});

describe("sumApiKeySpendSince", () => {
  const MONTH_START = new Date("2026-11-30T21:00:00Z");

  const insertDebitAt = async ({
    userId,
    apiKeyId,
    amount,
    createdAt,
    type = "usage_debit",
  }: {
    userId: string;
    apiKeyId: string;
    amount: number;
    createdAt: Date;
    type?: "usage_debit" | "refund";
  }): Promise<void> => {
    await db.insert(transaction).values({
      userId,
      type,
      currencyCode: "RUB",
      pool: "topup",
      amount,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: 0,
      apiKeyId,
      createdAt,
    });
  };

  it("sums the debits of each key since the month start, across two keys", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ topupAmount: 100_000 });
    const keyA = await seedApiKey(userId);
    const keyB = await seedApiKey(userId);
    await insertDebitAt({
      userId,
      apiKeyId: keyA,
      amount: -300,
      createdAt: new Date("2026-12-01T10:00:00Z"),
    });
    await insertDebitAt({
      userId,
      apiKeyId: keyA,
      amount: -200,
      createdAt: new Date("2026-12-05T10:00:00Z"),
    });
    await insertDebitAt({
      userId,
      apiKeyId: keyB,
      amount: -50,
      createdAt: new Date("2026-12-02T10:00:00Z"),
    });

    // Act
    const spent = await sumApiKeySpendSince({
      keyIds: [keyA, keyB],
      since: MONTH_START,
    });

    // Assert
    expect(spent.get(keyA)).toBe(500);
    expect(spent.get(keyB)).toBe(50);
  });

  it("counts a debit exactly at the boundary and ignores one a moment earlier", async () => {
    const userId = await seedUserWithBalance();
    const keyId = await seedApiKey(userId);
    await insertDebitAt({
      userId,
      apiKeyId: keyId,
      amount: -100,
      createdAt: MONTH_START,
    });
    await insertDebitAt({
      userId,
      apiKeyId: keyId,
      amount: -9000,
      createdAt: new Date(MONTH_START.getTime() - 1000),
    });

    const spent = await sumApiKeySpendSince({
      keyIds: [keyId],
      since: MONTH_START,
    });

    expect(spent.get(keyId)).toBe(100);
  });

  it("ignores credits and rows of other types, and lists keys without rows as zero", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const keyId = await seedApiKey(userId);
    const idleKeyId = await seedApiKey(userId);
    await insertDebitAt({
      userId,
      apiKeyId: keyId,
      amount: -400,
      createdAt: new Date("2026-12-03T10:00:00Z"),
    });
    await insertDebitAt({
      userId,
      apiKeyId: keyId,
      amount: 1000,
      createdAt: new Date("2026-12-03T11:00:00Z"),
      type: "refund",
    });

    // Act
    const spent = await sumApiKeySpendSince({
      keyIds: [keyId, idleKeyId],
      since: MONTH_START,
    });

    // Assert
    expect(spent.get(keyId)).toBe(400);
    expect(spent.get(idleKeyId)).toBe(0);
    expect(spent.size).toBe(2);
  });

  it("returns an empty map without a query for no keys", async () => {
    const spent = await sumApiKeySpendSince({ keyIds: [], since: MONTH_START });

    expect(spent.size).toBe(0);
  });
});

describe("reserveApiBudget against the real database", () => {
  const buildReserver = (
    holdStore = createApiBudgetHoldStore({ backend: createMemoryHoldBackend() })
  ) => createApiBudgetReserver({ holdStore: () => holdStore });

  const baseInput = {
    wantedUsd: 5,
    minimumUsd: 0.01,
    ttlMs: HOLD_TTL_MS,
  };

  it("never holds more than the balance in total across ten parallel reservations", async () => {
    // Arrange: 20 000 kopecks; each request wants $5 = 75 000.
    const userId = await seedUserWithBalance({ topupAmount: 20_000 });
    const keyId = await seedApiKey(userId);
    const reserver = buildReserver();

    // Act
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        reserver.reserve({
          ...baseInput,
          userId,
          apiKeyId: keyId,
          keySpendLimitMinor: null,
        })
      )
    );

    // Assert
    const totalHeld = results.reduce(
      (sum, result) =>
        sum + (result.kind === "reserved" ? result.reservation.heldMinor : 0),
      0
    );
    expect(totalHeld).toBe(20_000);
    expect(results.filter((result) => result.kind === "reserved")).toHaveLength(
      1
    );
    expect(
      results.filter((result) => result.kind === "insufficient_balance")
    ).toHaveLength(9);
  });

  it("refuses a key whose monthly limit is already spent", async () => {
    // Arrange: the key spent 15 000 of a 15 000 limit this month.
    const userId = await seedUserWithBalance({ topupAmount: 500_000 });
    const keyId = await seedApiKey(userId);
    await chargeThroughKey(userId, keyId, 1);

    // Act
    const result = await buildReserver().reserve({
      ...baseInput,
      userId,
      apiKeyId: keyId,
      keySpendLimitMinor: MINOR_PER_USD_AT_API_MARKUP,
    });

    // Assert
    expect(result).toMatchObject({
      kind: "key_limit_reached",
      limitMinor: MINOR_PER_USD_AT_API_MARKUP,
      spentMinor: MINOR_PER_USD_AT_API_MARKUP,
    });
  });

  it("holds at most what is left of the key's limit after this month's spend", async () => {
    const userId = await seedUserWithBalance({ topupAmount: 500_000 });
    const keyId = await seedApiKey(userId);
    await chargeThroughKey(userId, keyId, 1);

    const result = await buildReserver().reserve({
      ...baseInput,
      userId,
      apiKeyId: keyId,
      keySpendLimitMinor: MINOR_PER_USD_AT_API_MARKUP + 3000,
    });

    expect(result.kind === "reserved" && result.reservation.heldMinor).toBe(
      3000
    );
  });

  it("frees the held amount on release", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ topupAmount: 20_000 });
    const keyId = await seedApiKey(userId);
    const reserver = buildReserver();
    const input = {
      ...baseInput,
      userId,
      apiKeyId: keyId,
      keySpendLimitMinor: null,
    };
    const first = await reserver.reserve(input);
    const whileHeld = await reserver.reserve(input);

    // Act
    if (first.kind === "reserved") {
      await first.reservation.release();
    }
    const afterRelease = await reserver.reserve(input);

    // Assert
    expect(first.kind).toBe("reserved");
    expect(whileHeld.kind).toBe("insufficient_balance");
    expect(
      afterRelease.kind === "reserved" && afterRelease.reservation.heldMinor
    ).toBe(20_000);
  });

  it("holds no more than the real balance when a charge lands between the read and the hold", async () => {
    // Arrange: the balance is 20 000 when it is read. Before the hold is taken,
    // another request is charged 15 000 (charge committed, then its hold gone).
    const userId = await seedUserWithBalance({ topupAmount: 20_000 });
    const keyId = await seedApiKey(userId);
    const innerStore = createApiBudgetHoldStore({
      backend: createMemoryHoldBackend(),
    });
    let isChargeDone = false;
    const racingStore = {
      reserve: async (input: Parameters<typeof innerStore.reserve>[0]) => {
        if (!isChargeDone) {
          isChargeDone = true;
          await chargeThroughKey(userId, keyId, 1);
        }
        return await innerStore.reserve(input);
      },
    };

    // Act
    const result = await buildReserver(racingStore).reserve({
      ...baseInput,
      userId,
      apiKeyId: keyId,
      keySpendLimitMinor: null,
    });

    // Assert: 20 000 - 15 000 = 5 000 is all that is real.
    const realBalance = (await readBalance(userId)).topupAmount;
    expect(realBalance).toBe(5000);
    expect(result.kind).toBe("reserved");
    expect(
      result.kind === "reserved" && result.reservation.heldMinor
    ).toBeLessThanOrEqual(realBalance);
  });

  it("answers no_balance for a user without a balance row", async () => {
    const result = await buildReserver().reserve({
      ...baseInput,
      userId: randomUUID(),
      apiKeyId: randomUUID(),
      keySpendLimitMinor: null,
    });

    expect(result).toEqual({ kind: "no_balance" });
  });
});
