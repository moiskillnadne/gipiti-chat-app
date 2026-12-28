import { RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import { calculateReferralBonus } from "@/lib/billing/referral-bonus";

export type TopupBonusState = {
  /** A payment went through while the dialog was mounted. */
  hasPaid: boolean;
  /** What was promised for the payment the dialog is following. */
  promisedMinor: number;
};

export type TopupBonusAction =
  | { type: "promise"; isOffered: boolean; amountMajor: number }
  | { type: "paid" }
  | { type: "forget" };

export const INITIAL_TOPUP_BONUS: TopupBonusState = {
  hasPaid: false,
  promisedMinor: 0,
};

/** What a top-up of this many rubles would earn now; 0 for none. */
export const quoteTopupBonus = (
  { hasPaid }: TopupBonusState,
  { isOffered, amountMajor }: { isOffered: boolean; amountMajor: number }
): number =>
  isOffered && !hasPaid
    ? calculateReferralBonus(majorToMinorUnits(amountMajor, RUB_MINOR_UNITS))
    : 0;

export const reduceTopupBonus = (
  state: TopupBonusState,
  action: TopupBonusAction
): TopupBonusState => {
  switch (action.type) {
    case "promise":
      return { ...state, promisedMinor: quoteTopupBonus(state, action) };
    case "paid":
      return { ...state, hasPaid: true };
    default:
      return { ...state, promisedMinor: 0 };
  }
};
