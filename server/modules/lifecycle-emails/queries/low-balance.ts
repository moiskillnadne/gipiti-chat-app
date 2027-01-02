import { sql } from "drizzle-orm";

import { LOW_BALANCE_THRESHOLD_MINOR } from "@/lib/billing/constants";
import { db } from "@/server/db/connection";
import { balance, emailConsent, emailState } from "@/server/db/schema";

const total = sql`${balance.subscriptionAmount} + ${balance.topupAmount}`;

/**
 * Marks the subscribed accounts whose balance became low, and clears the mark
 * of anybody whose balance is back: also of an account that has unsubscribed,
 * or the mark would be stale when it returns.
 */
export const refreshLowBalanceMarks = async (now: Date): Promise<void> => {
  const at = now.toISOString();

  await db.execute(sql`
    UPDATE ${emailState}
    SET "low_balance_since" = ${at}, "updated_at" = ${at}
    FROM ${balance}
    WHERE ${balance.userId} = ${emailState.userId}
      AND ${emailState.lowBalanceSince} IS NULL
      AND ${balance.currencyCode} = 'RUB'
      AND ${total} < ${LOW_BALANCE_THRESHOLD_MINOR}
      AND (
        SELECT ${emailConsent.isGranted} FROM ${emailConsent}
        WHERE ${emailConsent.userId} = ${emailState.userId}
        ORDER BY ${emailConsent.id} DESC LIMIT 1
      )
  `);
  await db.execute(sql`
    UPDATE ${emailState}
    SET "low_balance_since" = NULL, "updated_at" = ${at}
    FROM ${balance}
    WHERE ${balance.userId} = ${emailState.userId}
      AND ${emailState.lowBalanceSince} IS NOT NULL
      AND (${balance.currencyCode} <> 'RUB'
        OR ${total} >= ${LOW_BALANCE_THRESHOLD_MINOR})
  `);
};
