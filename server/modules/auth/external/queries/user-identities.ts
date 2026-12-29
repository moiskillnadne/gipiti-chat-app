import { and, eq, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { user, userIdentity } from "@/server/db/schema";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

export type ServiceAccountKey = {
  provider: ExternalProviderId;
  providerUserId: string;
};

/**
 * Serialises everything that adds an identity for one service account, until
 * the transaction ends. Taken after the attempt and account rows and before
 * the sign-up locks, everywhere, so that no two transactions deadlock.
 */
export const lockServiceAccount = async (
  executor: DatabaseExecutor,
  { provider, providerUserId }: ServiceAccountKey
): Promise<void> => {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`sign-in-identity:${provider}:${providerUserId}`}, 0))`
  );
};

export type IdentityOwner = {
  identityId: string;
  userId: string;
  /** Read in the same query as the identity; the ticket is made under it. */
  tokenVersion: number;
};

export const findIdentityOwner = async (
  { provider, providerUserId }: ServiceAccountKey,
  executor: DatabaseExecutor = db
): Promise<IdentityOwner | null> => {
  const [owner] = await executor
    .select({
      identityId: userIdentity.id,
      userId: user.id,
      tokenVersion: user.tokenVersion,
    })
    .from(userIdentity)
    .innerJoin(user, eq(user.id, userIdentity.userId))
    .where(
      and(
        eq(userIdentity.provider, provider),
        eq(userIdentity.providerUserId, providerUserId)
      )
    );

  return owner ?? null;
};

export const touchIdentity = async (identityId: string): Promise<void> => {
  await db
    .update(userIdentity)
    .set({ lastUsedAt: new Date() })
    .where(eq(userIdentity.id, identityId));
};

export const insertIdentity = async (
  executor: DatabaseExecutor,
  values: ServiceAccountKey & { userId: string; email: string | null }
): Promise<void> => {
  await executor
    .insert(userIdentity)
    .values({ ...values, lastUsedAt: new Date() });
};

/** The account's identity of one service, or all of them. */
export const deleteIdentities = async (
  executor: DatabaseExecutor,
  userId: string,
  provider?: ExternalProviderId
): Promise<void> => {
  await executor
    .delete(userIdentity)
    .where(
      and(
        eq(userIdentity.userId, userId),
        provider ? eq(userIdentity.provider, provider) : undefined
      )
    );
};
