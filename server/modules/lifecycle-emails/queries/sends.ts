import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  ne,
  or,
  sql,
} from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type EmailKind, type EmailSend, emailSend } from "@/server/db/schema";
import { DAY_MS } from "@/server/modules/lifecycle-emails/moscow-time";

export const QUOTA_ERROR_CODES = [
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
];

/** Rows claimed and not finished: to retry or to give up. */
export const findClaimedSends = (): Promise<EmailSend[]> =>
  db
    .select()
    .from(emailSend)
    .where(eq(emailSend.status, "claimed"))
    .orderBy(asc(emailSend.createdAt));

/**
 * Letters that went out, or may have, since the start of the day: all of them
 * and letters 2-5 among them. The row of the letter about to go is not counted.
 */
export const countLettersSince = async (
  dayStart: Date,
  ownKey: string,
  executor: DatabaseExecutor
): Promise<{ all: number; tips: number }> => {
  const [row] = await executor
    .select({
      all: count(),
      tips: sql<number>`count(*) filter (where ${emailSend.kind} <> 'welcome')`.mapWith(
        Number
      ),
    })
    .from(emailSend)
    .where(
      and(
        // A letter is sent within a day of `created_at`: this uses its index.
        gte(emailSend.createdAt, new Date(dayStart.getTime() - DAY_MS)),
        gte(
          sql`coalesce(${emailSend.sentAt}, ${emailSend.createdAt})`,
          dayStart.toISOString()
        ),
        or(
          eq(emailSend.status, "sent"),
          and(eq(emailSend.status, "claimed"), gt(emailSend.attempts, 0))
        ),
        ne(emailSend.dedupeKey, ownKey)
      )
    );

  return { all: row?.all ?? 0, tips: row?.tips ?? 0 };
};

/** Whether Resend has refused for its quota since the given moment. */
export const hasQuotaRefusalSince = async (since: Date): Promise<boolean> => {
  const rows = await db
    .select({ id: emailSend.id })
    .from(emailSend)
    .where(
      and(
        inArray(emailSend.errorCode, QUOTA_ERROR_CODES),
        gte(emailSend.updatedAt, since)
      )
    )
    .limit(1);

  return rows.length > 0;
};

/** Takes the key for a first call; null when the key is taken already. */
export const insertClaim = async (
  claim: { userId: string; kind: EmailKind; dedupeKey: string; now: Date },
  executor: DatabaseExecutor
): Promise<EmailSend | null> => {
  const { now, ...values } = claim;
  const [row] = await executor
    .insert(emailSend)
    .values({
      ...values,
      status: "claimed",
      attempts: 1,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: emailSend.dedupeKey })
    .returning();

  return row ?? null;
};

/**
 * Counts the call before it is made, so that a crash during it never looks
 * like "no call was made". With no call that Resend may have accepted before,
 * this one is the first, and `created_at` moves to it.
 */
export const startAttempt = async (
  send: EmailSend,
  now: Date,
  executor: DatabaseExecutor
): Promise<EmailSend> => {
  const [row] = await executor
    .update(emailSend)
    .set({
      attempts: send.attempts + 1,
      errorCode: null,
      updatedAt: now,
      ...(send.attempts === 0 ? { createdAt: now } : {}),
    })
    .where(eq(emailSend.id, send.id))
    .returning();

  return row;
};

export const updateSend = async (
  id: string,
  values: Partial<
    Pick<EmailSend, "status" | "attempts" | "errorCode" | "resendId" | "sentAt">
  >
): Promise<void> => {
  await db
    .update(emailSend)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(emailSend.id, id));
};

export const deleteSend = async (
  id: string,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.delete(emailSend).where(eq(emailSend.id, id));
};
