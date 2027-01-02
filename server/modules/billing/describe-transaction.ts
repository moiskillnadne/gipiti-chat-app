/**
 * What a transaction row means beyond `amount`, which is only the change of
 * the balance: a renewal of 990 over a pool of 100 is stored as +890.
 */
import { chargedMinorOf } from "@/server/modules/billing/payment-history";

export type DescribableTransaction = {
  type: string;
  amount: number;
  subscriptionBalanceAfter: number;
  referenceId: string | null;
  metadata: {
    refundedAmount?: unknown;
    repaidAmount?: unknown;
    chargedMinor?: unknown;
  } | null;
  /** The row passes `isRealCardCharge`. */
  isCardCharge: boolean;
};

export type TransactionFacts = {
  isSubscriptionEnd: boolean;
  chargedMinor: number | null;
  burnedMinor: number | null;
  refundedMinor: number | null;
  repaidMinor: number | null;
};

/** The types `resetSubscriptionPool` writes. */
const POOL_RESET_TYPES: ReadonlySet<string> = new Set([
  "subscription_renewal",
  "subscription_purchase",
]);

/**
 * The end of a subscription is `assignFreePlan`: a renewal to an empty pool
 * that no payment and no subscription row stands behind. A paid renewal
 * carries the payment's id and a tester's the subscription's.
 */
const isEndOfSubscription = (row: DescribableTransaction): boolean =>
  row.type === "subscription_renewal" &&
  row.subscriptionBalanceAfter === 0 &&
  row.referenceId === null;

/** A reset sets the pool, so what was in it before is `after - amount`. */
const burnedBy = (row: DescribableTransaction): number | null => {
  if (!POOL_RESET_TYPES.has(row.type)) {
    return null;
  }
  const previous = row.subscriptionBalanceAfter - row.amount;

  return previous > 0 ? previous : null;
};

const positiveOrNull = (value: unknown): number | null =>
  typeof value === "number" && value > 0 ? value : null;

export const describeTransaction = (
  row: DescribableTransaction
): TransactionFacts => ({
  isSubscriptionEnd: isEndOfSubscription(row),
  chargedMinor: row.isCardCharge ? chargedMinorOf(row) : null,
  burnedMinor: burnedBy(row),
  refundedMinor:
    row.type === "refund" ? positiveOrNull(row.metadata?.refundedAmount) : null,
  repaidMinor:
    row.type === "debt_repayment"
      ? positiveOrNull(row.metadata?.repaidAmount)
      : null,
});
