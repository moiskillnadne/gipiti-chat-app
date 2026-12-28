import { eq, sql } from "drizzle-orm";

import { REFERRAL_MONTHLY_FRIEND_LIMIT } from "@/lib/billing/constants";
import { db } from "@/server/db/connection";
import { referral } from "@/server/db/schema";
import { MOSCOW_OFFSET_HOURS } from "@/server/modules/billing/moscow-month";

/** A payout still to be made: the hold is running or the cron has not come. */
const isHeld = sql`${referral.referrerSettledAt} is null and ${referral.blockedReason} is null and ${referral.referrerDueAt} is not null and ${referral.friendBonusMinor} > 0`;

/** The Moscow month of the friend's payment, which the limit counts by. */
const paymentMonth = sql`date_trunc('month', ${referral.paidAt} + make_interval(hours => ${sql.raw(String(MOSCOW_OFFSET_HOURS))}))`;

/**
 * All of one inviter's rows, each held one marked with whether the monthly
 * limit leaves it a place. The list and the totals both read this, so they
 * cannot disagree. Places of a month go to the rows already paid, then to the
 * held ones in the order the cron pays them, by due date (the same count as
 * `countPaidFriendsOfMonth` makes at payout).
 */
export const rankReferrerRows = (referrerUserId: string) =>
  db
    .select({
      id: referral.id,
      createdAt: referral.createdAt,
      blockedReason: referral.blockedReason,
      paidAt: referral.paidAt,
      friendBonusMinor: referral.friendBonusMinor,
      referrerBonusMinor: referral.referrerBonusMinor,
      referrerDueAt: referral.referrerDueAt,
      referrerSettledAt: referral.referrerSettledAt,
      referrerOutcome: referral.referrerOutcome,
      isHeld: sql<boolean>`coalesce(${isHeld}, false)`.as("is_held"),
      isOverMonthlyLimit: sql<boolean>`coalesce(${isHeld}, false) and
        count(*) filter (where ${referral.referrerOutcome} = 'paid') over (partition by ${paymentMonth})
        + count(*) filter (where ${isHeld}) over (partition by ${paymentMonth} order by ${referral.referrerDueAt}, ${referral.id})
        > ${sql.raw(String(REFERRAL_MONTHLY_FRIEND_LIMIT))}`.as(
        "is_over_monthly_limit"
      ),
    })
    .from(referral)
    .where(eq(referral.referrerUserId, referrerUserId))
    .as("referrer_rows");
