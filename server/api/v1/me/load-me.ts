import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { toMeDto } from "@/server/api/v1/_mappers/me";
import type { Me } from "@/server/api/v1/_schemas/me";
import { readAccountDeletionFlag } from "@/server/http/read-account-deletion-flag";
import { getBalance } from "@/server/modules/billing/balance";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { getTopupBounds } from "@/server/modules/billing/topup-bounds";
import { hasFirstPaymentBonus } from "@/server/modules/referrals/has-first-payment-bonus";
import { getActiveUserSubscription } from "@/server/modules/subscription/queries/get-active-user-subscription";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

/**
 * Signing in answers with the account too, and must not wait for a slow flag
 * service. The deletion calls wait, so that it cannot refuse a real deletion.
 */
export const ME_FLAG_TIMEOUT_MS = 1000;

/**
 * The account as `/me` shows it, or null when it does not exist.
 *
 * Read from the database on every call: a session holds a snapshot taken at
 * login.
 */
export const loadMe = async (userId: string): Promise<Me | null> => {
  const [
    user,
    activeSubscription,
    balance,
    minorUnits,
    isBonusAhead,
    isAccountDeletionEnabled,
  ] = await Promise.all([
    getUserById(userId),
    getActiveUserSubscription({ userId }),
    getBalance(userId),
    getMinorUnits(DEFAULT_CURRENCY_CODE),
    hasFirstPaymentBonus(userId),
    readAccountDeletionFlag(userId, { timeoutMs: ME_FLAG_TIMEOUT_MS }),
  ]);

  if (!user) {
    return null;
  }

  const topupBounds = getTopupBounds({
    isTester: user.isTester,
    minorUnits,
    balanceCurrencyCode: balance?.currencyCode ?? null,
  });

  return toMeDto({
    user,
    hasActiveSubscription: activeSubscription !== null,
    balance,
    topupBounds,
    hasFirstPaymentBonus: isBonusAhead,
    isAccountDeletionEnabled,
  });
};
