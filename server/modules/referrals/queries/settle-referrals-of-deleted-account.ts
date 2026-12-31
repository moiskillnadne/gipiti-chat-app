import { and, eq, isNull, or } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { referral } from "@/server/db/schema";

/**
 * Settles what hangs on a deleted account: clause 17.4 of the offer pays no
 * inviter's bonus when the inviter's OR the invited friend's account is deleted,
 * and nothing is credited to a deleted friend or mailed to a stub address. Locks every referral row of the account
 * first, the order `reconcileReferral` takes them in before any balance.
 */
export const settleReferralsOfDeletedAccount = async (
  { userId, now }: { userId: string; now: Date },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .select({ id: referral.id })
    .from(referral)
    .where(
      or(eq(referral.friendUserId, userId), eq(referral.referrerUserId, userId))
    )
    .orderBy(referral.id)
    .for("update");
  await executor
    .update(referral)
    .set({
      referrerOutcome: "unavailable",
      referrerSettledAt: now,
      updatedAt: now,
    })
    .where(
      and(
        or(
          eq(referral.friendUserId, userId),
          eq(referral.referrerUserId, userId)
        ),
        isNull(referral.referrerSettledAt)
      )
    );
  await executor
    .update(referral)
    .set({ friendBonusMinor: 0, updatedAt: now })
    .where(
      and(eq(referral.friendUserId, userId), isNull(referral.friendBonusMinor))
    );
};
