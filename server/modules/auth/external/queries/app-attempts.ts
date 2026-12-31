import { and, eq, isNotNull, type SQL } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type SignInAttempt, signInAttempt } from "@/server/db/schema";

// The mobile app's attempts, **expired and spent ones included**, unlike every
// other query of this table: they are read only to send a browser back to the
// app.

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
