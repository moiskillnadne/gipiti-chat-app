import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  balance,
  chat,
  emailSend,
  message,
  transaction,
  userSubscription,
} from "@/server/db/schema";
import { GENERATION_REFERENCE_TYPE } from "@/server/modules/billing/usage-debit-kind";
import { isEligibleForLetters } from "@/server/modules/email-preferences/eligibility";
import { findLettersAccount } from "@/server/modules/email-preferences/queries/account";
import { findLatestConsent } from "@/server/modules/email-preferences/queries/consents";
import { findEmailState } from "@/server/modules/email-preferences/queries/email-state";
import type { LetterFacts } from "@/server/modules/lifecycle-emails/letter-facts";

export type AccountFacts = Omit<LetterFacts, "isFlagOn"> & { email: string };

/**
 * The newest message of each chat of the user, then the newest of those: both
 * steps are index reads, whatever the size of `Message_v2`. Exported for the
 * test of its plan.
 */
export const lastUserMessageQuery = (
  userId: string,
  executor: DatabaseExecutor = db
) => {
  const newest = executor
    .select({ createdAt: message.createdAt })
    .from(message)
    .where(and(eq(message.chatId, chat.id), eq(message.role, "user")))
    .orderBy(desc(message.createdAt))
    .limit(1)
    .as("newest");

  return executor
    .select({
      at: sql<Date | null>`max(${newest.createdAt})`.mapWith(message.createdAt),
    })
    .from(chat)
    .innerJoinLateral(newest, sql`true`)
    .where(eq(chat.userId, userId));
};

/**
 * The latest charge for a chat turn, which stays when its chat is deleted.
 * `UserActivityDay` would not do: a visit writes it too. A charge of the public
 * API has its gateway reference even after its key is gone.
 */
export const lastChatChargeQuery = (
  userId: string,
  executor: DatabaseExecutor = db
) =>
  executor
    .select({ at: transaction.createdAt })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, "usage_debit"),
        isNull(transaction.apiKeyId),
        sql`${transaction.referenceType} is distinct from ${GENERATION_REFERENCE_TYPE}`
      )
    )
    .orderBy(desc(transaction.createdAt))
    .limit(1);

/** When the user last wrote in the chat. */
export const findLastWroteAt = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<Date | null> => {
  const [written] = await lastUserMessageQuery(userId, executor);
  const [charged] = await lastChatChargeQuery(userId, executor);
  const times = [written?.at, charged?.at].filter(
    (at): at is Date => at instanceof Date
  );

  return times.length > 0
    ? new Date(Math.max(...times.map((at) => at.getTime())))
    : null;
};

const findNextRenewalAt = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<Date | null> => {
  const [row] = await executor
    .select({ at: userSubscription.nextBillingDate })
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.userId, userId),
        eq(userSubscription.status, "active"),
        eq(userSubscription.cancelAtPeriodEnd, false)
      )
    )
    .limit(1);

  return row?.at ?? null;
};

/**
 * What is known about an account now, or null when it does not exist.
 * `ownKey` leaves out the row of the letter being retried.
 */
export const loadAccountFacts = async (
  userId: string,
  { executor = db, ownKey }: { executor?: DatabaseExecutor; ownKey?: string }
): Promise<AccountFacts | null> => {
  const account = await findLettersAccount(userId, executor);
  if (!account) {
    return null;
  }
  // One after another: a transaction has one connection.
  const state = await findEmailState(userId, executor);
  const consent = await findLatestConsent(userId, executor);
  const sends = await executor
    .select()
    .from(emailSend)
    .where(eq(emailSend.userId, userId));
  const [money] = await executor
    .select()
    .from(balance)
    .where(eq(balance.userId, userId));

  return {
    userId,
    email: account.email,
    isEligible: isEligibleForLetters(account),
    consentedAt: consent?.isGranted ? consent.createdAt : null,
    isStopped: Boolean(state?.stoppedAt),
    seriesStartedAt: state?.seriesStartedAt ?? null,
    lowBalanceSince: state?.lowBalanceSince ?? null,
    sends: sends
      .filter((send) => send.dedupeKey !== ownKey)
      .map(({ kind, sentAt, createdAt }) => ({
        kind,
        at: sentAt ?? createdAt,
      })),
    balance: money
      ? {
          currencyCode: money.currencyCode,
          totalMinor: money.subscriptionAmount + money.topupAmount,
        }
      : null,
    nextRenewalAt: await findNextRenewalAt(userId, executor),
    lastWroteAt: await findLastWroteAt(userId, executor),
  };
};
