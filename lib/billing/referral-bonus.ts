import {
  REFERRAL_BONUS_MAX_MAJOR_UNITS,
  REFERRAL_BONUS_PERCENT,
  REFERRAL_MIN_PAYMENT_MAJOR_UNITS,
  RUB_MINOR_UNITS,
} from "./constants";

const KOPECKS_PER_RUBLE = 10 ** RUB_MINOR_UNITS;
const PERCENT_BASE = 100;

/**
 * The bonus each side gets for a payment, in kopecks: the share of the payment
 * rounded UP to a whole ruble, at most the cap; zero below the minimum
 * payment. Integer arithmetic only, so a whole-ruble share is never rounded up
 * by float noise.
 */
export const calculateReferralBonus = (paymentMinor: number): number => {
  if (paymentMinor < REFERRAL_MIN_PAYMENT_MAJOR_UNITS * KOPECKS_PER_RUBLE) {
    return 0;
  }

  const shareScaled = paymentMinor * REFERRAL_BONUS_PERCENT;
  const scalePerRuble = PERCENT_BASE * KOPECKS_PER_RUBLE;
  const remainder = shareScaled % scalePerRuble;
  const rubles =
    (shareScaled - remainder) / scalePerRuble + (remainder > 0 ? 1 : 0);

  return Math.min(rubles, REFERRAL_BONUS_MAX_MAJOR_UNITS) * KOPECKS_PER_RUBLE;
};
