import { and, eq, type SQL, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { transaction } from "@/server/db/schema";
import { isRealCardCharge } from "@/server/modules/billing/queries/list-card-payments-page";

/** The currency the API threshold is counted in (debt and plans are RUB only). */
const PAID_CURRENCY_CODE = "RUB";

/**
 * The predicate of the partial index `transaction_user_payment_idx`
 * (migration `0060`), as SQL literals, character for character the list the
 * migration has. Not `inArray`: that sends bind parameters, and with them a
 * generic plan cannot prove that the query implies the index predicate, so
 * the index would go unused.
 */
const PAYMENT_ROW_TYPES_SQL: SQL = sql`${transaction.type} IN ('subscription_purchase', 'subscription_renewal', 'topup_purchase', 'refund')`;

/**
 * The card charge of a row, in SQL: the same rule as `chargedMinorOf`
 * (`payment-history.ts`). A top-up row credits the pool 1:1, so `amount` is the
 * charge; a subscription row's charge is `metadata.chargedMinor` when the card
 * paid something else than the pool got, and `subscription_balance_after`
 * otherwise, because the pool is reset exactly to the plan price. A unit test
 * pins the two together.
 */
export const cardChargeMinorSql: SQL = sql`(
  CASE
    WHEN ${transaction.type} = 'topup_purchase' THEN ${transaction.amount}
    ELSE coalesce(
      (${transaction.metadata} ->> 'chargedMinor')::bigint,
      ${transaction.subscriptionBalanceAfter}
    )
  END
)`;

/**
 * One row, two sums over the user's payment rows: what the card was charged
 * (rows that are real card charges, see `isRealCardCharge`) and what was
 * refunded (`metadata.refundedAmount` of `refund` rows).
 */
export const buildNetCardPaymentsQuery = (
  userId: string,
  executor: DatabaseExecutor = db
) =>
  executor
    .select({
      chargedMinor: sql<string>`coalesce(sum(
        CASE WHEN ${isRealCardCharge} THEN ${cardChargeMinorSql} ELSE 0 END
      ), 0)`,
      refundedMinor: sql<string>`coalesce(sum(
        CASE
          WHEN ${transaction.type} = 'refund'
            AND ${transaction.metadata} ->> 'isNotCredited' IS NULL
          THEN (${transaction.metadata} ->> 'refundedAmount')::bigint
          ELSE 0
        END
      ), 0)`,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.currencyCode, PAID_CURRENCY_CODE),
        PAYMENT_ROW_TYPES_SQL
      )
    );

/**
 * What the account has paid in total over its lifetime, in RUB minor units:
 * real card charges (subscription purchases and renewals, top-ups) minus
 * refunds, floored at 0 (a refund of a charge that was never put on the
 * balance, `metadata.isNotCredited`, is left out). Bonuses, adjustments, the zero renewal written when
 * a subscription ends and a tester's card-less renewal never count. Other
 * currencies are ignored.
 */
export const sumNetCardPaymentsMinor = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<number> => {
  const [row] = await buildNetCardPaymentsQuery(userId, executor);
  if (!row) {
    return 0;
  }

  // bigint sums come back as text; amounts are far below 2^53.
  return Math.max(0, Number(row.chargedMinor) - Number(row.refundedMinor));
};
