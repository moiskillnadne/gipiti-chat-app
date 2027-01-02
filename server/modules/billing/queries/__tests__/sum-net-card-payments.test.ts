import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { chargedMinorOf } from "@/server/modules/billing/payment-history";

vi.mock("@/server/db/connection", () => ({ db: {} }));

const { cardChargeMinorSql, sumNetCardPaymentsMinor } = await import(
  "@/server/modules/billing/queries/sum-net-card-payments"
);

const dialect = new PgDialect();

describe("cardChargeMinorSql", () => {
  it("takes `amount` for a top-up and the subscription pool after a reset otherwise, like chargedMinorOf", () => {
    // Arrange
    const { sql: renderedSql } = dialect.sqlToQuery(cardChargeMinorSql);
    const row = { amount: 700, subscriptionBalanceAfter: 1500 };

    // Act
    const topupCharge = chargedMinorOf({ ...row, type: "topup_purchase" });
    const renewalCharge = chargedMinorOf({
      ...row,
      type: "subscription_renewal",
    });

    // Assert
    expect(renderedSql).toContain(
      `"type" = 'topup_purchase' THEN "Transaction"."amount"`
    );
    expect(renderedSql.replace(/\s+/g, " ")).toContain(
      `ELSE coalesce( ("Transaction"."metadata" ->> 'chargedMinor')::bigint, "Transaction"."subscription_balance_after" )`
    );
    expect(topupCharge).toBe(700);
    expect(renewalCharge).toBe(1500);
  });

  it("reads a discounted charge from the row, like chargedMinorOf", () => {
    // Act
    const charge = chargedMinorOf({
      type: "subscription_renewal",
      amount: 900,
      subscriptionBalanceAfter: 1500,
      metadata: { chargedMinor: 1000 },
    });

    // Assert
    expect(charge).toBe(1000);
  });
});

describe("sumNetCardPaymentsMinor", () => {
  const executorReturning = (rows: unknown[]) =>
    ({
      select: () => ({
        from: () => ({ where: () => Promise.resolve(rows) }),
      }),
    }) as never;

  it("subtracts refunds from charges", async () => {
    // Arrange
    const executor = executorReturning([
      { chargedMinor: "60000", refundedMinor: "10000" },
    ]);

    // Act
    const paid = await sumNetCardPaymentsMinor("user-1", executor);

    // Assert
    expect(paid).toBe(50_000);
  });

  it("floors at zero when refunds exceed charges", async () => {
    // Arrange
    const executor = executorReturning([
      { chargedMinor: "100", refundedMinor: "5000" },
    ]);

    // Act
    const paid = await sumNetCardPaymentsMinor("user-1", executor);

    // Assert
    expect(paid).toBe(0);
  });

  it("is zero without rows", async () => {
    // Arrange
    const executor = executorReturning([]);

    // Act
    const paid = await sumNetCardPaymentsMinor("user-1", executor);

    // Assert
    expect(paid).toBe(0);
  });
});
