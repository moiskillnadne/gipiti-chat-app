import { rememberTokenVersion } from "@/server/modules/auth/token-version";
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
  /** More would be forfeited than the person confirmed; nothing changed. */
  | { kind: "balance_changed"; current: ForfeitAmount }
  /** Gone already, or signed out everywhere since the proof. */
  | { kind: "account_changed" };

/**
 * Deletes the caller's account for good. The order matters: the confirmed
 * remainder (checked again under the balance lock), the proof, then the charges at CloudPayments (nothing is changed when it does not confirm),
 * then the connected services, then everything of ours in one transaction.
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
  await revokeIntegrations(userId);

  const erased = await eraseAccount({
    userId,
    tokenVersion: owner.tokenVersion,
    expectedForfeitMinor,
  });
  if (erased.kind !== "erased") {
    return erased;
  }
  await rememberTokenVersion(userId, erased.tokenVersion);
  console.log("[account-deletion] deleted", { userId });

  return { kind: "deleted", email: erased.email };
};
