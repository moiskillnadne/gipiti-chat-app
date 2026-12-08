import { getBalance } from "@/server/modules/billing/balance";
import { holdsSubscription } from "@/server/modules/subscription/holds-subscription";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

export type ApiKeyAccessState =
  | "available"
  | "email_not_verified"
  | "subscription_required"
  | "no_balance"
  | "disabled";

export type ApiKeyAccess = {
  state: ApiKeyAccessState;
  /** The balance's currency; null when the account has no balance row. */
  currencyCode: string | null;
  /** The account's email, for the checks that need to prove the password. */
  email: string | null;
};

/**
 * May this user issue a key now. `isEnabled` is the feature flag evaluated
 * for the user by the caller (this module may not import the flag). The
 * checks run in the order of `POST /me/api-keys`: flag, verified email, a
 * held subscription, a positive balance. Everything is read from the database, not from the
 * session's login-time snapshot.
 */
export const getApiKeyAccess = async ({
  userId,
  isEnabled,
}: {
  userId: string;
  isEnabled: boolean;
}): Promise<ApiKeyAccess | null> => {
  const [userRecord, balance, hasSubscription] = await Promise.all([
    getUserById(userId),
    getBalance(userId),
    holdsSubscription(userId),
  ]);
  if (!userRecord) {
    return null;
  }

  const currencyCode = balance?.currencyCode ?? null;
  const email = userRecord.email;

  if (!isEnabled) {
    return { state: "disabled", currencyCode, email };
  }
  if (!userRecord.emailVerified) {
    return { state: "email_not_verified", currencyCode, email };
  }
  if (!hasSubscription) {
    return { state: "subscription_required", currencyCode, email };
  }
  if (!balance || balance.total <= 0) {
    return { state: "no_balance", currencyCode, email };
  }

  return { state: "available", currencyCode, email };
};
