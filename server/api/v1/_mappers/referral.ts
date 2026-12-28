import {
  DEFAULT_CURRENCY_CODE,
  REFERRAL_BONUS_MAX_MAJOR_UNITS,
  REFERRAL_BONUS_PERCENT,
  REFERRAL_HOLD_DAYS,
  REFERRAL_MIN_PAYMENT_MAJOR_UNITS,
  REFERRAL_MONTHLY_FRIEND_LIMIT,
  RUB_MINOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import type { Money } from "@/server/api/v1/_schemas/money";
import type { ReferralSummaryDtoShape } from "@/server/api/v1/_schemas/referral";
import { MOSCOW_OFFSET_HOURS } from "@/server/modules/billing/moscow-month";
import type { ReferralSummary } from "@/server/modules/referrals/get-referral-summary";

const HOUR_MS = 60 * 60 * 1000;

/**
 * The Moscow calendar day of an instant: the inviter is not told the minute a
 * friend signed up or paid.
 */
const toMoscowDate = (instant: Date): string =>
  new Date(instant.getTime() + MOSCOW_OFFSET_HOURS * HOUR_MS)
    .toISOString()
    .slice(0, "YYYY-MM-DD".length);

/** Referral amounts are rubles whatever the caller's balance is. */
const toRubles = (amountMinor: number): Money => ({
  amountMinor,
  currencyCode: DEFAULT_CURRENCY_CODE,
});

const toRublesFromMajor = (amountMajor: number): Money =>
  toRubles(majorToMinorUnits(amountMajor, RUB_MINOR_UNITS));

/** The part of the terms a new friend is told too. */
export const buildReferralTerms = () => ({
  percent: REFERRAL_BONUS_PERCENT,
  max: toRublesFromMajor(REFERRAL_BONUS_MAX_MAJOR_UNITS),
  minPayment: toRublesFromMajor(REFERRAL_MIN_PAYMENT_MAJOR_UNITS),
});

export const toReferralSummaryDto = ({
  access,
  link,
  earnedMinor,
  pendingMinor,
  friends,
}: ReferralSummary): ReferralSummaryDtoShape => ({
  access: { state: access },
  link,
  terms: {
    ...buildReferralTerms(),
    holdDays: REFERRAL_HOLD_DAYS,
    monthlyFriendLimit: REFERRAL_MONTHLY_FRIEND_LIMIT,
  },
  earned: toRubles(earnedMinor),
  pending: toRubles(pendingMinor),
  friends: friends.map(({ joinedAt, status, bonusMinor, payoutAt }) => ({
    joinedAt: toMoscowDate(joinedAt),
    status,
    bonus: bonusMinor === null ? null : toRubles(bonusMinor),
    payoutAt: payoutAt ? toMoscowDate(payoutAt) : null,
  })),
});
