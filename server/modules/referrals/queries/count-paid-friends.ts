import { and, count, eq, gte, lt } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { referral } from "@/server/db/schema";
import {
  parseMoscowMonth,
  toMoscowMonth,
} from "@/server/modules/billing/moscow-month";

/**
 * How many friends who paid in the Moscow month of `paidAt` the inviter has
 * been paid for.
 */
export const countPaidFriendsOfMonth = async (
  { referrerUserId, paidAt }: { referrerUserId: string; paidAt: Date },
  executor: DatabaseExecutor
): Promise<number> => {
  const month = parseMoscowMonth(toMoscowMonth(paidAt));
  if (!month) {
    throw new Error("Payment date is out of the supported range");
  }

  const [row] = await executor
    .select({ total: count() })
    .from(referral)
    .where(
      and(
        eq(referral.referrerUserId, referrerUserId),
        eq(referral.referrerOutcome, "paid"),
        gte(referral.paidAt, month.from),
        lt(referral.paidAt, month.to)
      )
    );

  return row?.total ?? 0;
};
