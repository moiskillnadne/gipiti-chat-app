import { and, eq, gt, isNull } from "drizzle-orm";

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

/**
 * Spends a ticket, once, in one UPDATE, and only while the account still has
 * the token version the ticket was made under: a password reset or a takeover
 * in between leaves it opening nothing.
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
      and(
        eq(signInAttempt.ticketHash, ticketHash),
        isNull(signInAttempt.ticketUsedAt),
        gt(signInAttempt.ticketExpiresAt, now),
        gt(signInAttempt.expiresAt, now),
        eq(user.id, signInAttempt.userId),
        eq(user.tokenVersion, signInAttempt.accountTokenVersion)
      )
    )
    .returning({
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      isTester: user.isTester,
      tokenVersion: user.tokenVersion,
    });

  return account ?? null;
};
