import { desc } from "drizzle-orm";

import { db } from "@/server/db/connection";

import type { ReferralProgress } from "../referral-friend-status";
import { rankReferrerRows } from "./rank-referrer-rows";

export type ReferredFriendRow = ReferralProgress & { joinedAt: Date };

/**
 * The inviter's newest friends. Selects nothing that says who a friend is or
 * what they paid.
 */
export const listReferredFriends = async (
  referrerUserId: string,
  limit: number
): Promise<ReferredFriendRow[]> => {
  const rows = rankReferrerRows(referrerUserId);

  return await db
    .select({
      joinedAt: rows.createdAt,
      blockedReason: rows.blockedReason,
      paidAt: rows.paidAt,
      friendBonusMinor: rows.friendBonusMinor,
      referrerBonusMinor: rows.referrerBonusMinor,
      referrerDueAt: rows.referrerDueAt,
      referrerSettledAt: rows.referrerSettledAt,
      referrerOutcome: rows.referrerOutcome,
      isOverMonthlyLimit: rows.isOverMonthlyLimit,
    })
    .from(rows)
    .orderBy(desc(rows.createdAt), desc(rows.id))
    .limit(limit);
};
