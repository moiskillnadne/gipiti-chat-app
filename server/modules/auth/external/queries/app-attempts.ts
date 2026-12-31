import { and, eq, isNotNull } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type SignInAttempt, signInAttempt } from "@/server/db/schema";

/**
 * The mobile app's attempt of a browser, **expired ones included**, unlike
 * every other query of this table: it is read only to send that browser back
 * to the app.
 */
export const findAppAttemptByBrowser = async (
  browserHash: string
): Promise<SignInAttempt | null> => {
  const [attempt] = await db
    .select()
    .from(signInAttempt)
    .where(
      and(
        eq(signInAttempt.browserHash, browserHash),
        eq(signInAttempt.purpose, "sign_in"),
        isNotNull(signInAttempt.appRedirect)
      )
    );

  return attempt ?? null;
};
