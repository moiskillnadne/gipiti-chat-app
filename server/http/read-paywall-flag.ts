import {
  isPaywallEnabled,
  isSubscriptionAltPaymentsEnabled,
  isTopupAltPaymentsEnabled,
} from "@/server/flags";
import { withTimeout } from "@/server/with-timeout";

/** Every chat asks, so a slow flag service must not hold the answer. */
export const PAYWALL_FLAG_TIMEOUT_MS = 1000;

type UserFlag = typeof isPaywallEnabled;

/**
 * The user is named explicitly: a bearer caller has no cookie for the flag SDK
 * to read. A flag that cannot be read in time counts as off. Never rejects.
 */
const readUserFlag = async (
  flagToRead: UserFlag,
  flagName: string,
  userId: string
): Promise<boolean> => {
  try {
    return await withTimeout(
      flagToRead.run({ identify: { user: { id: userId } } }),
      PAYWALL_FLAG_TIMEOUT_MS
    );
  } catch (error) {
    console.warn("[paywall] could not read the flag", {
      flag: flagName,
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};

/** Whether the account's chat may show the payment window. */
export const readPaywallFlag = (userId: string): Promise<boolean> =>
  readUserFlag(isPaywallEnabled, "isPaywallEnabled", userId);

/** Whether that window may offer SBP, T-Pay and SberPay. */
export const readTopupAltPaymentsFlag = (userId: string): Promise<boolean> =>
  readUserFlag(isTopupAltPaymentsEnabled, "isTopupAltPaymentsEnabled", userId);

/** Whether that window may offer SBP and T-Pay for a subscription. */
export const readSubscriptionAltPaymentsFlag = (
  userId: string
): Promise<boolean> =>
  readUserFlag(
    isSubscriptionAltPaymentsEnabled,
    "isSubscriptionAltPaymentsEnabled",
    userId
  );
