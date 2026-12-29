import { and, eq, isNull, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import {
  authSession,
  integrationAction,
  integrationConnection,
  integrationOAuthState,
  type User,
  user,
} from "@/server/db/schema";
import { API_KEY_REVOCATION_REASONS } from "@/server/modules/api-keys/policy";
import { revokeAllApiKeysOfUser } from "@/server/modules/api-keys/queries/revoke-api-keys";
import { deleteIdentities } from "@/server/modules/auth/external/queries/user-identities";
import { grantDeferredWelcomeBonus } from "@/server/modules/billing/balance";
import { PASSWORD_CHANGED_REVOCATION_REASON } from "@/server/modules/users/queries/update-user-password";

/**
 * Forgets the connected services, the consent screens still open and the
 * changes that wait for an approval. No call to a service is made: a network
 * call has no place under the account's lock.
 */
const deleteIntegrations = async (
  tx: DatabaseExecutor,
  userId: string
): Promise<void> => {
  // Before the connections: deleting those would only blank the reference.
  await tx
    .delete(integrationAction)
    .where(
      and(
        eq(integrationAction.userId, userId),
        eq(integrationAction.status, "pending")
      )
    );
  await tx
    .delete(integrationConnection)
    .where(eq(integrationConnection.userId, userId));
  await tx
    .delete(integrationOAuthState)
    .where(eq(integrationOAuthState.userId, userId));
};

/**
 * Hands an account whose email was never verified to the person who has just
 * proven the mailbox. Whoever made it may be someone else, so every way they
 * could have kept is ended: the password, pending links and codes, linked
 * services, web and API sessions, API keys, and the services connected for the
 * chat: the new owner's chats must not reach a stranger's workspace. Chats,
 * projects and memory stay. Must run in a transaction that holds the
 * account's row.
 *
 * @returns the account's new token version
 */
export const takeOverUnverifiedAccount = async (
  tx: DatabaseExecutor,
  account: User
): Promise<number> => {
  const now = new Date();
  const [updated] = await tx
    .update(user)
    .set({
      password: null,
      resetPasswordToken: null,
      resetPasswordTokenExpiry: null,
      emailVerificationCode: null,
      emailVerificationCodeExpiry: null,
      emailVerificationAttempts: 0,
      emailVerified: true,
      tokenVersion: sql`${user.tokenVersion} + 1`,
      updatedAt: now,
    })
    .where(eq(user.id, account.id))
    .returning({ tokenVersion: user.tokenVersion });

  await tx
    .update(authSession)
    .set({ revokedAt: now, revokedReason: PASSWORD_CHANGED_REVOCATION_REASON })
    .where(
      and(eq(authSession.userId, account.id), isNull(authSession.revokedAt))
    );
  await revokeAllApiKeysOfUser(
    {
      userId: account.id,
      reason: API_KEY_REVOCATION_REASONS.passwordReset,
      now,
    },
    tx
  );
  await deleteIdentities(tx, account.id);
  await deleteIntegrations(tx, account.id);

  // An account made through the API has waited for this proof.
  if (account.signupPlatform !== null) {
    await grantDeferredWelcomeBonus(account.id, tx);
  }

  return updated.tokenVersion;
};
