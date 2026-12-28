import type { Referral } from "@/server/db/schema";

export type ReferralFriendStatus =
  | "registered"
  | "awaiting_payout"
  | "paid"
  | "refunded"
  | "limit"
  | "not_counted";

/** The fields of a row that say where one invited friend stands. */
export type ReferralProgress = Pick<
  Referral,
  | "blockedReason"
  | "paidAt"
  | "friendBonusMinor"
  | "referrerBonusMinor"
  | "referrerDueAt"
  | "referrerSettledAt"
  | "referrerOutcome"
> & {
  /** Held, and past the inviter's monthly limit: it will not be paid. */
  isOverMonthlyLimit: boolean;
};

export type ReferralFriendState = {
  status: ReferralFriendStatus;
  /** What the inviter got or is to get; null when there is no figure. */
  bonusMinor: number | null;
  /** When the held bonus is due. */
  payoutAt: Date | null;
};

const SETTLED_STATUSES = {
  paid: "paid",
  refunded: "refunded",
  limit: "limit",
  unavailable: "not_counted",
} as const;

const withoutBonus = (status: ReferralFriendStatus): ReferralFriendState => ({
  status,
  bonusMinor: null,
  payoutAt: null,
});

export const describeReferralFriend = (
  progress: ReferralProgress
): ReferralFriendState => {
  if (progress.blockedReason) {
    return withoutBonus("not_counted");
  }

  if (progress.referrerSettledAt && progress.referrerOutcome) {
    const status = SETTLED_STATUSES[progress.referrerOutcome];

    return status === "paid"
      ? { status, bonusMinor: progress.referrerBonusMinor, payoutAt: null }
      : withoutBonus(status);
  }

  if (!progress.paidAt) {
    return withoutBonus("registered");
  }

  // A refund already took the friend's bonus: the inviter's will be nothing.
  if (progress.friendBonusMinor === 0) {
    return withoutBonus("refunded");
  }

  if (progress.isOverMonthlyLimit) {
    return withoutBonus("limit");
  }

  return {
    status: "awaiting_payout",
    bonusMinor: progress.friendBonusMinor,
    payoutAt: progress.referrerDueAt,
  };
};
