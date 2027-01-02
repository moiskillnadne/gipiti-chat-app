import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { emailConsent, emailSend, emailState, user } from "@/server/db/schema";
import { lockLettersAccount } from "@/server/modules/email-preferences/queries/account";

/** Confirmed accounts the job has not decided about, oldest first. */
export const findUndecidedAccounts = (
  limit: number
): Promise<{ userId: string; isWithheld: boolean }[]> =>
  db
    .select({
      userId: user.id,
      isWithheld: sql<boolean>`${user.signupBonusWithheldReason} is not null`,
    })
    .from(user)
    .leftJoin(emailState, eq(emailState.userId, user.id))
    .where(
      and(
        eq(user.emailVerified, true),
        isNull(user.deletedAt),
        isNull(emailState.userId)
      )
    )
    .orderBy(asc(user.createdAt))
    .limit(limit);

/** Writes the decision about the welcome letter; an existing row stays. */
export const insertEmailState = async (
  userId: string,
  seriesStartedAt: Date | null
): Promise<boolean> =>
  await db.transaction(async (tx) => {
    const account = await lockLettersAccount(userId, tx);
    if (!account || account.deletedAt) {
      return false;
    }
    const inserted = await tx
      .insert(emailState)
      .values({ userId, seriesStartedAt })
      .onConflictDoNothing()
      .returning({ userId: emailState.userId });

    return inserted.length > 0;
  });

/** Accounts whose welcome letter has not been tried yet. */
export const findPendingWelcomes = (
  limit: number
): Promise<{ userId: string }[]> =>
  db
    .select({ userId: emailState.userId })
    .from(emailState)
    .innerJoin(user, eq(user.id, emailState.userId))
    .leftJoin(
      emailSend,
      eq(emailSend.dedupeKey, sql`'welcome:' || ${emailState.userId}`)
    )
    .where(
      and(
        isNotNull(emailState.seriesStartedAt),
        isNull(emailSend.id),
        isNull(emailState.stoppedAt),
        eq(user.emailVerified, true),
        isNull(user.deletedAt),
        isNull(user.signupBonusWithheldReason)
      )
    )
    .orderBy(asc(emailState.seriesStartedAt))
    .limit(limit);

/**
 * Accounts with a consent in force that letters 2-5 may go to: those with a low
 * balance first, the rest in a new order each run, so that a run cut short by
 * time does not always leave out the same ones.
 */
export const findSubscribers = async (): Promise<string[]> => {
  const latest = db
    .selectDistinctOn([emailConsent.userId], {
      userId: emailConsent.userId,
      isGranted: emailConsent.isGranted,
    })
    .from(emailConsent)
    .orderBy(emailConsent.userId, desc(emailConsent.id))
    .as("latest");
  const rows = await db
    .select({ userId: latest.userId })
    .from(latest)
    .innerJoin(user, eq(user.id, latest.userId))
    .leftJoin(emailState, eq(emailState.userId, latest.userId))
    .where(
      and(
        eq(latest.isGranted, true),
        eq(user.emailVerified, true),
        isNull(user.deletedAt),
        isNull(user.signupBonusWithheldReason),
        isNull(emailState.stoppedAt)
      )
    )
    .orderBy(sql`${emailState.lowBalanceSince} is null`, sql`random()`);

  return rows.map(({ userId }) => userId);
};
