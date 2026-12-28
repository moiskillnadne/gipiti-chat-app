import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { getBalance } from "@/server/modules/billing/balance";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

import { buildReferralLink } from "./build-referral-link";
import { listReferredFriends } from "./queries/list-referred-friends";
import { sumReferralBonuses } from "./queries/sum-referral-bonuses";
import {
  describeReferralFriend,
  type ReferralFriendState,
} from "./referral-friend-status";

export const REFERRAL_FRIEND_LIST_LIMIT = 100;

export type ReferralAccess = "available" | "email_not_verified" | "unavailable";

export type ReferralSummary = {
  access: ReferralAccess;
  /** Null unless the access is `available`. */
  link: string | null;
  earnedMinor: number;
  pendingMinor: number;
  friends: (ReferralFriendState & { joinedAt: Date })[];
};

const decideAccess = (
  isEmailVerified: boolean,
  currencyCode: string | null
): ReferralAccess => {
  // First: confirming an email would not help such a balance.
  if (currencyCode !== DEFAULT_CURRENCY_CODE) {
    return "unavailable";
  }

  return isEmailVerified ? "available" : "email_not_verified";
};

/** The inviter's page of the account; null when the account does not exist. */
export const getReferralSummary = async (
  userId: string
): Promise<ReferralSummary | null> => {
  const [user, balance, totals, rows] = await Promise.all([
    getUserById(userId),
    getBalance(userId),
    sumReferralBonuses(userId),
    listReferredFriends(userId, REFERRAL_FRIEND_LIST_LIMIT),
  ]);

  if (!user) {
    return null;
  }

  const access = decideAccess(
    user.emailVerified,
    balance?.currencyCode ?? null
  );

  return {
    access,
    link: access === "available" ? buildReferralLink(user.referralCode) : null,
    ...totals,
    friends: rows.map(({ joinedAt, ...progress }) => ({
      joinedAt,
      ...describeReferralFriend(progress),
    })),
  };
};
