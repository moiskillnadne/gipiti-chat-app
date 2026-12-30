import {
  type ApiPaymentProgress,
  getApiPaymentProgress,
} from "@/server/modules/api-keys/get-api-payment-progress";
import { getBalance } from "@/server/modules/billing/balance";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

export type ApiKeyAccessState =
  | "available"
  | "email_not_verified"
  | "purchase_required"
  | "no_balance"
  | "disabled";

export type ApiKeyAccess = {
  state: ApiKeyAccessState;
  /** The balance's currency; null when the account has no balance row. */
  currencyCode: string | null;
  /** The account's email, for the checks that need to prove the password. */
  email: string | null;
  /**
   * How much the account has paid against what keys need; null while the
   * feature is off for the account (nothing is revealed then).
   */
  payments: Pick<ApiPaymentProgress, "paid" | "required"> | null;
  /**
   * Set for an account made through a sign-in service that has no password
   * yet: a key is made on proof of the password, so none can be made.
   */
  isPasswordMissing?: true;
};

/**
 * May this user issue a key now. `isEnabled` is the feature flag evaluated
 * for the user by the caller (this module may not import the flag). The
 * checks run in the order of `POST /me/api-keys`: flag, verified email,
 * enough paid in total (`getApiPaymentProgress`), a positive balance.
 * Everything is read from the database, not from the session's login-time
 * snapshot.
 */
export const getApiKeyAccess = async ({
  userId,
  isEnabled,
}: {
  userId: string;
  isEnabled: boolean;
}): Promise<ApiKeyAccess | null> => {
  const [userRecord, balance, progress] = await Promise.all([
    getUserById(userId),
    getBalance(userId),
    getApiPaymentProgress(userId),
  ]);
  if (!userRecord) {
    return null;
  }

  const currencyCode = balance?.currencyCode ?? null;
  const email = userRecord.email;
  const payments = { paid: progress.paid, required: progress.required };
  const missing =
    userRecord.password === null ? ({ isPasswordMissing: true } as const) : {};

  if (!isEnabled) {
    return { state: "disabled", currencyCode, email, payments: null };
  }
  if (!userRecord.emailVerified) {
    return { state: "email_not_verified", currencyCode, email, payments };
  }
  if (!progress.isMet) {
    return { state: "purchase_required", currencyCode, email, payments };
  }
  if (!balance || balance.total <= 0) {
    return { state: "no_balance", currencyCode, email, payments };
  }

  return { state: "available", currencyCode, email, payments, ...missing };
};
