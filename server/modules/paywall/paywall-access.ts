import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";

export type PaywallAccountFacts = {
  /** Card charges minus refunds over the account's lifetime. */
  netCardPaymentsMinor: number;
  /** By the rule that says who may buy (`holdsSubscription`). */
  hasSubscription: boolean;
  /** The currency of the balance row, or null when there is none. */
  balanceCurrencyCode: string | null;
  isTester: boolean;
};

export type PaywallAccess = {
  /** The account may be shown the payment window. */
  isEligible: boolean;
  /** A tester may open it by hand although the account has paid. */
  isPreviewAllowed: boolean;
};

/** What the flag's holder may see. With the flag off nobody gets this far. */
export const decidePaywallAccess = ({
  netCardPaymentsMinor,
  hasSubscription,
  balanceCurrencyCode,
  isTester,
}: PaywallAccountFacts): PaywallAccess => {
  // An account without a balance row gets a ruble one.
  const isRubleBalance =
    (balanceCurrencyCode ?? DEFAULT_CURRENCY_CODE) === DEFAULT_CURRENCY_CODE;

  return {
    isEligible:
      netCardPaymentsMinor === 0 && !hasSubscription && isRubleBalance,
    isPreviewAllowed: isTester,
  };
};
