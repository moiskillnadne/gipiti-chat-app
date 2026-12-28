import {
  REFERRAL_HOLD_DAYS,
  REFERRAL_MONTHLY_FRIEND_LIMIT,
} from "@/lib/billing/constants";
import { calculateReferralBonus } from "@/lib/billing/referral-bonus";
import type { Referral } from "@/server/db/schema";

export type ReferralBlockReason = NonNullable<Referral["blockedReason"]>;

export type ReferrerOutcome = NonNullable<Referral["referrerOutcome"]>;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the invited account looks like a repeat of a person: nobody is paid
 * then. A withheld sign-up bonus for the address alone does not count, as many
 * people share one address.
 */
export const decideReferralBlock = ({
  friendWithheldReason,
  friendDeviceId,
  referrerDeviceId,
}: {
  friendWithheldReason: string | null;
  friendDeviceId: string | null;
  referrerDeviceId: string | null;
}): ReferralBlockReason | null => {
  if (friendWithheldReason === "same_mailbox") {
    return "same_mailbox";
  }
  const isSameDevice =
    friendDeviceId !== null && friendDeviceId === referrerDeviceId;

  return friendWithheldReason === "device" || isSameDevice ? "device" : null;
};

export const calculateReferrerDueAt = (paidAt: Date): Date =>
  new Date(paidAt.getTime() + REFERRAL_HOLD_DAYS * DAY_MS);

export type ReferrerDecision = {
  outcome: ReferrerOutcome;
  /** Zero unless the outcome is `paid`. */
  bonusMinor: number;
};

/** What the inviter gets once the hold is over. */
export const decideReferrerPayout = ({
  remainingPaymentMinor,
  isReferrerPayable,
  paidFriendsInMonth,
}: {
  /** The friend's payment minus its refunds. */
  remainingPaymentMinor: number;
  /** The account still exists and its balance is in rubles. */
  isReferrerPayable: boolean;
  /** Other friends of the same month the inviter was already paid for. */
  paidFriendsInMonth: number;
}): ReferrerDecision => {
  const bonusMinor = calculateReferralBonus(remainingPaymentMinor);

  if (bonusMinor === 0) {
    return { outcome: "refunded", bonusMinor: 0 };
  }
  if (!isReferrerPayable) {
    return { outcome: "unavailable", bonusMinor: 0 };
  }
  if (paidFriendsInMonth >= REFERRAL_MONTHLY_FRIEND_LIMIT) {
    return { outcome: "limit", bonusMinor: 0 };
  }

  return { outcome: "paid", bonusMinor };
};
