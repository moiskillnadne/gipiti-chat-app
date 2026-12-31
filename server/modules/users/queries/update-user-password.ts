import { and, eq, isNull, sql } from "drizzle-orm";
import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { authSession, type User, user, userIdentity } from "@/server/db/schema";
import { API_KEY_REVOCATION_REASONS } from "@/server/modules/api-keys/policy";
import { revokeAllApiKeysOfUser } from "@/server/modules/api-keys/queries/revoke-api-keys";

/** `AuthSession.revoked_reason` of a session ended by a new password. */
export const PASSWORD_CHANGED_REVOCATION_REASON = "password_changed";

/**
 * Sets a new password and ends every session of the account, in one
 * transaction:
 *
 * - the password is stored;
 * - `token_version` goes up by one, which ends the web cookies and the API
 *   access tokens issued so far;
 * - the account's API sessions are revoked, so their refresh tokens stop
 *   working too.
 *
 * - unless `shouldKeepApiKeys` is set, every API key of the account is
 *   revoked too (reason `password_reset`), and every linked sign-in service is
 *   disconnected: whoever took the mailbox first may have left one. So is a
 *   pending reset token spent. A plain change leaves it, or whoever holds the
 *   password could keep the mailbox's owner out by changing it again and again.
 *
 * A new password that left old sessions alive would not lock out whoever
 * made the owner change it.
 *
 * The caller passes the returned `tokenVersion` on to `rememberTokenVersion`,
 * so that the cache learns the new number at once.
 *
 * @returns the updated row; empty when no account has this id, or its token
 * version is not `expectedTokenVersion`. It carries
 * `hasDisconnectedServices` when a sign-in service was disconnected.
 */
export async function updateUserPassword({
  userId,
  hashedPassword,
  shouldKeepApiKeys = false,
  expectedTokenVersion,
}: {
  userId: string;
  hashedPassword: string;
  /**
   * Revoking is the default: a password set without the old one (the emailed
   * reset) means the account may be compromised, and a forgotten caller must
   * fail safe. Only a plain change by the signed-in owner keeps the keys (the
   * owner's decision of 2026-12-07). The reset call's shape, without this
   * field, is pinned by `tests/characterization/auth-actions.test.ts`.
   */
  shouldKeepApiKeys?: boolean;
  /**
   * The token version the caller's proof was read under. When the account has
   * moved on (a reset, a takeover), nothing is written: a change in flight
   * must not put the earlier holder's password back.
   */
  expectedTokenVersion?: number;
}): Promise<(User & { hasDisconnectedServices?: true })[]> {
  try {
    return await db.transaction(async (tx) => {
      const now = new Date();

      const updatedUsers = await tx
        .update(user)
        .set({
          password: hashedPassword,
          ...(!shouldKeepApiKeys && {
            resetPasswordToken: null,
            resetPasswordTokenExpiry: null,
          }),
          tokenVersion: sql`${user.tokenVersion} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(user.id, userId),
            isNull(user.deletedAt),
            expectedTokenVersion === undefined
              ? undefined
              : eq(user.tokenVersion, expectedTokenVersion)
          )
        )
        .returning();
      // Nothing was written, so nothing of the account's is ended either.
      if (updatedUsers.length === 0) {
        return updatedUsers;
      }

      await tx
        .update(authSession)
        .set({
          revokedAt: now,
          revokedReason: PASSWORD_CHANGED_REVOCATION_REASON,
        })
        .where(
          and(eq(authSession.userId, userId), isNull(authSession.revokedAt))
        );

      if (!shouldKeepApiKeys) {
        await revokeAllApiKeysOfUser(
          {
            userId,
            reason: API_KEY_REVOCATION_REASONS.passwordReset,
            now,
          },
          tx
        );
        const disconnected = await tx
          .delete(userIdentity)
          .where(eq(userIdentity.userId, userId))
          .returning({ id: userIdentity.id });
        if (disconnected.length > 0) {
          return updatedUsers.map((updated) => ({
            ...updated,
            hasDisconnectedServices: true as const,
          }));
        }
      }

      return updatedUsers;
    });
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to update user password"
    );
  }
}
