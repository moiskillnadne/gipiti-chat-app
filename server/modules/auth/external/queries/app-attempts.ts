import { and, eq, isNotNull, isNull, type SQL } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type SignInAttempt, signInAttempt } from "@/server/db/schema";

// The mobile app's attempts, **expired and spent ones included**, unlike every
// other query of this table: they only send a browser back to the app, and
// `spendAppState` takes a `state` away.

const findAppAttempt = async (matches: SQL): Promise<SignInAttempt | null> => {
  const [attempt] = await db
    .select()
    .from(signInAttempt)
    .where(
      and(
        matches,
        eq(signInAttempt.purpose, "sign_in"),
        isNotNull(signInAttempt.appRedirect)
      )
    );

  return attempt ?? null;
};

export const findAppAttemptByBrowser = async (
  browserHash: string
): Promise<SignInAttempt | null> =>
  await findAppAttempt(eq(signInAttempt.browserHash, browserHash));

/** The `state` stays in the row after it is spent. */
export const findAppAttemptByState = async (
  stateHash: string
): Promise<SignInAttempt | null> =>
  await findAppAttempt(eq(signInAttempt.stateHash, stateHash));

/**
 * Ends the trip of an app's attempt for a `state` that came back to a browser
 * it does not belong to, or while its service is off. Its address may be read
 * and passed on, so it must open nothing afterwards, with any cookie.
 */
export const spendAppState = async (
  stateHash: string,
  now: Date
): Promise<void> => {
  await db
    .update(signInAttempt)
    .set({ stateUsedAt: now })
    .where(
      and(
        eq(signInAttempt.stateHash, stateHash),
        isNotNull(signInAttempt.appRedirect),
        isNull(signInAttempt.stateUsedAt)
      )
    );
};
