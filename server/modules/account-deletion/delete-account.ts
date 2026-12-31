import { tryRememberTokenVersion } from "@/server/modules/auth/token-version";
import { getBalance } from "@/server/modules/billing/balance";
import {
  type ForfeitAmount,
  isForfeitConfirmed,
} from "@/server/modules/billing/queries/forfeit-balance";
import { cancelSubscription } from "@/server/modules/subscription/cancel-subscription";
import { confirmOwner, type DeletionProof } from "./confirm-owner";
import { eraseAccount } from "./erase-account";
import { revokeIntegrations } from "./revoke-integrations";

export type DeleteAccountResult =
  /** `email` is the old address, for `finishDeletion`. */
  | { kind: "deleted"; email: string }
  | { kind: "invalid_password" }
  | { kind: "invalid_code" }
  | { kind: "rate_limited" }
  | { kind: "limiter_unavailable" }
  /** CloudPayments did not confirm that the charges are over. */
  | { kind: "subscription_not_cancelled" }
  /** The database was too busy; nothing of ours changed. */
  | { kind: "busy" }
  /** More would be forfeited than the person confirmed; nothing changed. */
  | { kind: "balance_changed"; current: ForfeitAmount }
  /** Gone already, or signed out everywhere since the proof. */
  | { kind: "account_changed" };

/** Waits before the next try to tell Redis, in milliseconds. */
const CACHE_RETRY_DELAYS_MS = [200, 1000];

/**
 * A lost write would let an old web session live until the cached version
 * expires. API sessions do not depend on it: their rows are gone.
 */
const rememberNewVersion = async (
  userId: string,
  version: number
): Promise<void> => {
  if (await tryRememberTokenVersion(userId, version)) {
    return;
  }
  for (const delay of CACHE_RETRY_DELAYS_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (await tryRememberTokenVersion(userId, version)) {
      return;
    }
  }
  console.error("[account-deletion] new token version not cached", { userId });
};

/**
 * Deletes the caller's account for good. In order: the confirmed remainder, the
 * proof, the charges at CloudPayments (nothing is changed when it does not
 * confirm), everything of ours in one transaction (which checks the remainder
 * again under the balance lock), and after the commit the new token version and
 * the connected services. A refusal that comes late (409 or 502 from under the
 * lock, or `busy`) can follow a cancelled renewal, and nothing else.
 */
export const deleteAccount = async ({
  userId,
  proof,
  expectedForfeitMinor,
  ip,
}: {
  userId: string;
  proof: DeletionProof;
  /** What the person was shown as the remainder they lose. */
  expectedForfeitMinor?: number;
  ip: string | null;
}): Promise<DeleteAccountResult> => {
  // First, so that a stale number cancels nothing and spends no code check.
  const held = await getBalance(userId);
  if (held && !isForfeitConfirmed(held.total, expectedForfeitMinor)) {
    return {
      kind: "balance_changed",
      current: { amountMinor: held.total, currencyCode: held.currencyCode },
    };
  }

  const owner = await confirmOwner({ userId, proof, ip });
  if (owner.status === "no_account") {
    return { kind: "account_changed" };
  }
  if (owner.status !== "confirmed") {
    return { kind: owner.status };
  }

  // Outside any transaction: the provider is never called under the lock.
  const cancelled = await cancelSubscription({ userId });
  if (cancelled.kind !== "cancelled" && cancelled.kind !== "not_found") {
    return { kind: "subscription_not_cancelled" };
  }
  const erased = await eraseAccount({
    userId,
    tokenVersion: owner.tokenVersion,
    expectedForfeitMinor,
  });
  if (erased.kind !== "erased") {
    return erased;
  }
  await rememberNewVersion(userId, erased.tokenVersion);
  await revokeIntegrations(userId, erased.connections);
  console.log("[account-deletion] deleted", { userId });

  return { kind: "deleted", email: erased.email };
};
