import { sql } from "drizzle-orm";

import { db } from "@/server/db/connection";

import { rankReferrerRows } from "./rank-referrer-rows";

export type ReferralBonusTotals = {
  earnedMinor: number;
  pendingMinor: number;
};

/** What the inviter was paid and what is still to come, over all their rows. */
export const sumReferralBonuses = async (
  referrerUserId: string
): Promise<ReferralBonusTotals> => {
  const rows = rankReferrerRows(referrerUserId);
  const [totals] = await db
    .select({
      earned: sql<string>`coalesce(sum(${rows.referrerBonusMinor}), 0)`,
      // `friend_bonus_minor` is what the payment is still worth after refunds.
      pending: sql<string>`coalesce(sum(${rows.friendBonusMinor}) filter (where ${rows.isHeld} and not ${rows.isOverMonthlyLimit}), 0)`,
    })
    .from(rows);

  return {
    earnedMinor: Number(totals?.earned ?? 0),
    pendingMinor: Number(totals?.pending ?? 0),
  };
};
