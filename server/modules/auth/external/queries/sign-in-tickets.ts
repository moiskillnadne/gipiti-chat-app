import { and, eq, gt, isNotNull, isNull } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { signInAttempt, type User, user } from "@/server/db/schema";

export const writeTicket = async (
  executor: DatabaseExecutor,
  {
    attemptId,
    userId,
    accountTokenVersion,
    ticketHash,
    ticketExpiresAt,
  }: {
    attemptId: string;
    userId: string;
    accountTokenVersion: number;
    ticketHash: string;
    ticketExpiresAt: Date;
  }
): Promise<void> => {
  await executor
    .update(signInAttempt)
    .set({
      userId,
      accountTokenVersion,
      ticketHash,
      ticketExpiresAt,
      ticketUsedAt: null,
    })
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        isNull(signInAttempt.ticketHash),
        gt(signInAttempt.expiresAt, new Date())
      )
    );
};

export type TicketAccount = Pick<
  User,
  "id" | "email" | "emailVerified" | "isTester" | "tokenVersion"
>;

/** What an UPDATE that spends a ticket must still find true. */
const isLiveTicket = (ticketHash: string, now: Date) => [
  eq(signInAttempt.ticketHash, ticketHash),
  eq(signInAttempt.purpose, "sign_in"),
  isNull(signInAttempt.ticketUsedAt),
  gt(signInAttempt.ticketExpiresAt, now),
  gt(signInAttempt.expiresAt, now),
  eq(user.id, signInAttempt.userId),
  eq(user.tokenVersion, signInAttempt.accountTokenVersion),
];

const ticketAccountColumns = {
  id: user.id,
  email: user.email,
  emailVerified: user.emailVerified,
  isTester: user.isTester,
  tokenVersion: user.tokenVersion,
};

/**
 * Spends a ticket of the website, once, in one UPDATE, and only while the
 * account still has the token version the ticket was made under: a password
 * reset or a takeover in between leaves it opening nothing. A ticket of the
 * mobile app is left alone.
 */
export const spendTicket = async (
  ticketHash: string,
  now: Date
): Promise<TicketAccount | null> => {
  const [account] = await db
    .update(signInAttempt)
    .set({ ticketUsedAt: now })
    .from(user)
    .where(
      and(...isLiveTicket(ticketHash, now), isNull(signInAttempt.appRedirect))
    )
    .returning(ticketAccountColumns);

  return account ?? null;
};

/** The same for a ticket of the mobile app, with the challenge to prove. */
export const spendAppTicket = async (
  ticketHash: string,
  now: Date
): Promise<(TicketAccount & { appChallenge: string | null }) | null> => {
  const [account] = await db
    .update(signInAttempt)
    .set({ ticketUsedAt: now })
    .from(user)
    .where(
      and(
        ...isLiveTicket(ticketHash, now),
        isNotNull(signInAttempt.appRedirect)
      )
    )
    .returning({
      ...ticketAccountColumns,
      appChallenge: signInAttempt.appChallenge,
    });

  return account ?? null;
};
