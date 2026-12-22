import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  chargeUsage,
  resetSubscriptionPool,
} from "@/server/modules/billing/balance";
import {
  closeDatabaseConnection,
  connectionPoolSize,
  readBalance,
  readTransactions,
  resetMoneyTables,
  seedCurrency,
  seedFxRate,
  seedUserWithBalance,
  settleWithinDeadline,
} from "@/tests/integration/helpers";

/**
 * With 100 RUB per USD and the x1.5 usage markup, 1 USD of provider cost is
 * charged as 150 RUB = 15 000 minor units.
 */
const RUB_PER_USD = 100;
const MINOR_UNITS_PER_USD_COST = 15_000;

/**
 * More charges at once than the pool has connections: a charge that needed a
 * second connection inside its transaction would wait for one forever.
 */
const CONCURRENT_CHARGES = connectionPoolSize() + 5;

/** Far above what the charges take (well under a second), below the test timeout. */
const HUNG_CHARGES_DEADLINE_MS = 3000;

describe("chargeUsage against a real database", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    await seedFxRate(RUB_PER_USD);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("drains the subscription pool before the top-up pool", async () => {
    // Arrange
    const userId = await seedUserWithBalance({
      subscriptionAmount: 5000,
      topupAmount: 30_000,
    });

    // Act: 1 USD costs 15 000 minor units, more than the subscription pool.
    const result = await chargeUsage({ userId, usdCost: 1 });

    // Assert
    const balanceAfter = await readBalance(userId);
    expect(balanceAfter.subscriptionAmount).toBe(0);
    expect(balanceAfter.topupAmount).toBe(20_000);
    expect(result).toMatchObject({
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: 20_000,
    });

    const transactions = await readTransactions(userId);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      type: "usage_debit",
      amount: -MINOR_UNITS_PER_USD_COST,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: 20_000,
      currencyCode: "RUB",
    });
  });

  it("floors the balance at zero and records the uncharged remainder", async () => {
    // Arrange
    const userId = await seedUserWithBalance({
      subscriptionAmount: 3000,
      topupAmount: 2000,
    });

    // Act
    await chargeUsage({ userId, usdCost: 1 });

    // Assert
    const balanceAfter = await readBalance(userId);
    expect(balanceAfter.subscriptionAmount).toBe(0);
    expect(balanceAfter.topupAmount).toBe(0);

    const [debit] = await readTransactions(userId);
    expect(debit.amount).toBe(-5000);
    expect(debit.metadata).toMatchObject({
      requestedAmount: MINOR_UNITS_PER_USD_COST,
      shortfallAmount: MINOR_UNITS_PER_USD_COST - 5000,
    });
  });

  it("takes the shortfall into debt within the limit and records it", async () => {
    // Arrange
    const userId = await seedUserWithBalance({
      subscriptionAmount: 3000,
      topupAmount: 2000,
    });

    // Act: 1 USD is 15 000 minor, the pools hold 5 000, the limit is 1 000 major.
    await chargeUsage({ userId, usdCost: 1, debtLimitMajorUnits: 1000 });

    // Assert
    const balanceAfter = await readBalance(userId);
    expect(balanceAfter.subscriptionAmount).toBe(0);
    expect(balanceAfter.topupAmount).toBe(-10_000);
    const [debit] = await readTransactions(userId);
    expect(debit).toMatchObject({
      amount: -MINOR_UNITS_PER_USD_COST,
      topupBalanceAfter: -10_000,
    });
    expect(debit.metadata).toEqual({
      requestedAmount: MINOR_UNITS_PER_USD_COST,
      debtAmount: 10_000,
    });
  });

  it("floors what is past the debt limit", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ topupAmount: 2000 });

    // Act: 10 USD is 150 000 minor, the limit 100 000.
    await chargeUsage({ userId, usdCost: 10, debtLimitMajorUnits: 1000 });

    // Assert
    expect((await readBalance(userId)).topupAmount).toBe(-100_000);
    const [debit] = await readTransactions(userId);
    expect(debit.amount).toBe(-102_000);
    expect(debit.metadata).toMatchObject({
      debtAmount: 100_000,
      shortfallAmount: 48_000,
    });
  });

  it("takes only the room left when a repeated charge finds the pool in debt", async () => {
    // Arrange
    const userId = await seedUserWithBalance({ topupAmount: 0 });

    // Act: 4 USD = 60 000 minor twice; the second finds -60 000, room 40 000.
    await chargeUsage({ userId, usdCost: 4, debtLimitMajorUnits: 1000 });
    await chargeUsage({ userId, usdCost: 4, debtLimitMajorUnits: 1000 });

    // Assert
    expect((await readBalance(userId)).topupAmount).toBe(-100_000);
    const debits = await readTransactions(userId);
    expect(debits.map((debit) => debit.amount).sort((a, b) => a - b)).toEqual([
      -60_000, -40_000,
    ]);
  });

  it("never turns a debit into a credit on a pool in debt without a limit", async () => {
    // Arrange
    const userId = await seedUserWithBalance({
      subscriptionAmount: 3000,
      topupAmount: -5000,
    });

    // Act
    await chargeUsage({ userId, usdCost: 1 });

    // Assert
    const balanceAfter = await readBalance(userId);
    expect(balanceAfter.subscriptionAmount).toBe(0);
    expect(balanceAfter.topupAmount).toBe(-5000);
    const [debit] = await readTransactions(userId);
    expect(debit.amount).toBe(-3000);
  });

  it("charges nothing when there is no FX rate for the balance currency", async () => {
    // Arrange
    await resetMoneyTables();
    const userId = await seedUserWithBalance({ topupAmount: 10_000 });

    // Act
    const result = await chargeUsage({ userId, usdCost: 1 });

    // Assert
    expect(result).toBeNull();
    expect((await readBalance(userId)).topupAmount).toBe(10_000);
    expect(await readTransactions(userId)).toHaveLength(0);
  });

  it("charges nothing for a user without a balance row", async () => {
    // Act
    const result = await chargeUsage({
      userId: "00000000-0000-4000-8000-000000000000",
      usdCost: 1,
    });

    // Assert
    expect(result).toBeNull();
  });

  it("applies every one of several concurrent charges exactly once", async () => {
    // Arrange
    const startingTopup = 1_000_000;
    const userId = await seedUserWithBalance({ topupAmount: startingTopup });
    const usdCostPerCharge = 0.5;
    const minorPerCharge = MINOR_UNITS_PER_USD_COST * usdCostPerCharge;

    // Act: without the row lock, concurrent read-modify-write would lose updates.
    await settleWithinDeadline(
      Promise.all(
        Array.from({ length: CONCURRENT_CHARGES }, () =>
          chargeUsage({ userId, usdCost: usdCostPerCharge })
        )
      ),
      HUNG_CHARGES_DEADLINE_MS
    );

    // Assert
    const balanceAfter = await readBalance(userId);
    expect(balanceAfter.topupAmount).toBe(
      startingTopup - CONCURRENT_CHARGES * minorPerCharge
    );

    const transactions = await readTransactions(userId);
    expect(transactions).toHaveLength(CONCURRENT_CHARGES);
    expect(transactions.every(({ amount }) => amount === -minorPerCharge)).toBe(
      true
    );
    // Each charge saw the balance the previous one left: all different.
    const balancesAfter = new Set(
      transactions.map(({ topupBalanceAfter }) => topupBalanceAfter)
    );
    expect(balancesAfter.size).toBe(CONCURRENT_CHARGES);
  });

  it("completes concurrent charges for more users than the pool has connections", async () => {
    // Arrange
    const startingTopup = 100_000;
    const userIds = await Promise.all(
      Array.from({ length: CONCURRENT_CHARGES }, () =>
        seedUserWithBalance({ topupAmount: startingTopup })
      )
    );

    // Act: every charge is in its transaction at once, one connection each.
    const results = await settleWithinDeadline(
      Promise.all(userIds.map((userId) => chargeUsage({ userId, usdCost: 1 }))),
      HUNG_CHARGES_DEADLINE_MS
    );

    // Assert
    expect(results.map((result) => result?.amount)).toEqual(
      userIds.map(() => MINOR_UNITS_PER_USD_COST)
    );

    const balancesAfter = await Promise.all(userIds.map(readBalance));
    expect(balancesAfter.map(({ topupAmount }) => topupAmount)).toEqual(
      userIds.map(() => startingTopup - MINOR_UNITS_PER_USD_COST)
    );

    const transactionsPerUser = await Promise.all(
      userIds.map(readTransactions)
    );
    expect(transactionsPerUser.map(({ length }) => length)).toEqual(
      userIds.map(() => 1)
    );
  });

  describe("repayment on a subscription renewal", () => {
    it("writes the renewal row unchanged and a separate debt_repayment row", async () => {
      // Arrange
      const userId = await seedUserWithBalance({
        subscriptionAmount: 700,
        topupAmount: -30_000,
      });

      // Act
      const result = await resetSubscriptionPool({
        userId,
        amount: 100_000,
        type: "subscription_renewal",
        referenceId: "sub-1",
      });

      // Assert
      expect(result).toMatchObject({
        amount: 100_000 - 700,
        subscriptionBalanceAfter: 100_000,
        repaidAmount: 30_000,
      });
      const balanceAfter = await readBalance(userId);
      expect(balanceAfter.subscriptionAmount).toBe(70_000);
      expect(balanceAfter.topupAmount).toBe(0);

      const rows = await readTransactions(userId);
      expect(rows).toHaveLength(2);
      const renewal = rows.find((row) => row.type === "subscription_renewal");
      const repayment = rows.find((row) => row.type === "debt_repayment");
      expect(renewal).toMatchObject({
        amount: 100_000 - 700,
        subscriptionBalanceAfter: 100_000,
        topupBalanceAfter: -30_000,
      });
      expect(repayment).toMatchObject({
        amount: 0,
        pool: "subscription",
        subscriptionBalanceAfter: 70_000,
        topupBalanceAfter: 0,
        metadata: { repaidAmount: 30_000 },
      });
    });

    it("repays only what the new subscription pool covers", async () => {
      // Arrange
      const userId = await seedUserWithBalance({ topupAmount: -100_000 });

      // Act
      await resetSubscriptionPool({ userId, amount: 40_000 });

      // Assert
      const balanceAfter = await readBalance(userId);
      expect(balanceAfter.subscriptionAmount).toBe(0);
      expect(balanceAfter.topupAmount).toBe(-60_000);
    });

    it("writes no repayment row when there is no debt", async () => {
      // Arrange
      const userId = await seedUserWithBalance({ topupAmount: 5000 });

      // Act
      await resetSubscriptionPool({ userId, amount: 40_000 });

      // Assert
      const rows = await readTransactions(userId);
      expect(rows.map((row) => row.type)).toEqual(["subscription_renewal"]);
      expect((await readBalance(userId)).topupAmount).toBe(5000);
    });
  });
});
