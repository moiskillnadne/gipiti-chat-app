import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import {
  readPaywallFlag,
  readSubscriptionAltPaymentsFlag,
  readTopupAltPaymentsFlag,
} from "@/server/http/read-paywall-flag";
import { getBalance } from "@/server/modules/billing/balance";
import { canGetEmailBonus } from "@/server/modules/billing/can-get-email-bonus";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { sumNetCardPaymentsMinor } from "@/server/modules/billing/queries/sum-net-card-payments";
import {
  getTopupBounds,
  type TopupBounds,
} from "@/server/modules/billing/topup-bounds";
import { hasFirstPaymentBonus } from "@/server/modules/referrals/has-first-payment-bonus";
import { holdsSubscription } from "@/server/modules/subscription/holds-subscription";
import { getUserById } from "@/server/modules/users/queries/get-by-id";
import { decidePaywallAccess, type PaywallAccess } from "./paywall-access";

export type Paywall = PaywallAccess & {
  isEmailBonusOffered: boolean;
  hasFirstPaymentBonus: boolean;
  hasAlternativePaymentMethods: boolean;
  hasSubscriptionAlternativePaymentMethods: boolean;
  topupBounds: TopupBounds | null;
};

/** The answer for an account that is shown no window. */
const NO_PAYWALL: Paywall = {
  isEligible: false,
  isPreviewAllowed: false,
  isEmailBonusOffered: false,
  hasFirstPaymentBonus: false,
  hasAlternativePaymentMethods: false,
  hasSubscriptionAlternativePaymentMethods: false,
  topupBounds: null,
};

/**
 * Whether the account's chat may show the payment window, and what it says
 * there, or null when the account does not exist. Read from the database on
 * every call. A failed money read rejects: "may pay" is never answered from a
 * failure.
 */
export const loadPaywall = async (userId: string): Promise<Paywall | null> => {
  // Every chat calls this: with the flag off it costs no query.
  if (!(await readPaywallFlag(userId))) {
    return NO_PAYWALL;
  }

  const [user, netCardPaymentsMinor, hasSubscription, balance] =
    await Promise.all([
      getUserById(userId),
      sumNetCardPaymentsMinor(userId),
      holdsSubscription(userId),
      getBalance(userId),
    ]);

  if (!user) {
    return null;
  }

  const balanceCurrencyCode = balance?.currencyCode ?? null;
  const access = decidePaywallAccess({
    netCardPaymentsMinor,
    hasSubscription,
    balanceCurrencyCode,
    isTester: user.isTester,
  });

  if (!(access.isEligible || access.isPreviewAllowed)) {
    return NO_PAYWALL;
  }

  const [
    isEmailBonusOffered,
    isFirstPaymentBonusAhead,
    hasAlternativePaymentMethods,
    hasSubscriptionAlternativePaymentMethods,
    minorUnits,
  ] = await Promise.all([
    canGetEmailBonus(userId),
    hasFirstPaymentBonus(userId),
    readTopupAltPaymentsFlag(userId),
    readSubscriptionAltPaymentsFlag(userId),
    getMinorUnits(DEFAULT_CURRENCY_CODE),
  ]);

  return {
    ...access,
    isEmailBonusOffered,
    // Only a ruble balance is paid the bonus.
    hasFirstPaymentBonus:
      isFirstPaymentBonusAhead &&
      (balanceCurrencyCode ?? DEFAULT_CURRENCY_CODE) === DEFAULT_CURRENCY_CODE,
    hasAlternativePaymentMethods,
    hasSubscriptionAlternativePaymentMethods,
    topupBounds: getTopupBounds({
      isTester: user.isTester,
      minorUnits,
      balanceCurrencyCode,
    }),
  };
};
