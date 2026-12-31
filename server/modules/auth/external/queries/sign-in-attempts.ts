import { and, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type SignInAttempt, signInAttempt } from "@/server/db/schema";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

// Every query here checks the expiry: the clean-up is hourly, so expired rows
// live on.

export const insertSignInAttempt = async (
  values: typeof signInAttempt.$inferInsert
): Promise<void> => {
  await db.insert(signInAttempt).values(values);
};

/**
 * Spends the `state` of a trip to a service and replaces the browser secret,
 * in one UPDATE: state, browser and service must all be the attempt's own, so
 * a forged, repeated or borrowed return changes nothing.
 */
export const spendState = async ({
  stateHash,
  browserHash,
  provider,
  newBrowserHash,
  now,
}: {
  stateHash: string;
  browserHash: string;
  provider: ExternalProviderId;
  newBrowserHash: string;
  now: Date;
}): Promise<SignInAttempt | null> => {
  const [spent] = await db
    .update(signInAttempt)
    .set({ stateUsedAt: now, browserHash: newBrowserHash })
    .where(
      and(
        eq(signInAttempt.stateHash, stateHash),
        eq(signInAttempt.browserHash, browserHash),
        eq(signInAttempt.provider, provider),
        inArray(signInAttempt.purpose, ["sign_in", "link"]),
        isNull(signInAttempt.stateUsedAt),
        gt(signInAttempt.expiresAt, now)
      )
    )
    .returning();

  return spent ?? null;
};

/** Conditions of an attempt that is between the return and the sign-in. */
const isOpenSignIn = (now: Date) => [
  eq(signInAttempt.purpose, "sign_in"),
  isNotNull(signInAttempt.stateUsedAt),
  isNotNull(signInAttempt.providerUserId),
  isNull(signInAttempt.ticketHash),
  gt(signInAttempt.expiresAt, now),
];

export const findOpenSignInByBrowser = async (
  browserHash: string,
  now: Date
): Promise<SignInAttempt | null> => {
  const [attempt] = await db
    .select()
    .from(signInAttempt)
    .where(
      and(eq(signInAttempt.browserHash, browserHash), ...isOpenSignIn(now))
    );

  return attempt ?? null;
};

/** Takes the row for the rest of the transaction; null when it is finished. */
export const lockOpenSignIn = async (
  executor: DatabaseExecutor,
  attemptId: string,
  now: Date
): Promise<SignInAttempt | null> => {
  const [attempt] = await executor
    .select()
    .from(signInAttempt)
    .where(and(eq(signInAttempt.id, attemptId), ...isOpenSignIn(now)))
    .for("update");

  return attempt ?? null;
};

export const saveServiceProfile = async (
  attemptId: string,
  profile: { providerUserId: string; providerEmail: string | null }
): Promise<void> => {
  await db
    .update(signInAttempt)
    .set(profile)
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        gt(signInAttempt.expiresAt, new Date())
      )
    );
};
