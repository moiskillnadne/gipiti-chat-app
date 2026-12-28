import { describe, expect, it } from "vitest";

import {
  describeReferralFriend,
  type ReferralProgress,
} from "@/server/modules/referrals/referral-friend-status";

const DUE = new Date("2027-01-02T09:00:00.000Z");

const progress = (
  overrides: Partial<ReferralProgress> = {}
): ReferralProgress => ({
  blockedReason: null,
  paidAt: null,
  friendBonusMinor: null,
  referrerBonusMinor: null,
  referrerDueAt: null,
  referrerSettledAt: null,
  referrerOutcome: null,
  isOverMonthlyLimit: false,
  ...overrides,
});

const paidProgress = (
  overrides: Partial<ReferralProgress> = {}
): ReferralProgress =>
  progress({
    paidAt: new Date("2026-12-26T09:00:00.000Z"),
    friendBonusMinor: 15_000,
    referrerDueAt: DUE,
    ...overrides,
  });

const none = { bonusMinor: null, payoutAt: null };

describe("describeReferralFriend", () => {
  it("is registered until a payment is recorded", () => {
    expect(describeReferralFriend(progress())).toEqual({
      status: "registered",
      ...none,
    });
  });

  it("awaits the payout with the bonus and its date while held", () => {
    expect(describeReferralFriend(paidProgress())).toEqual({
      status: "awaiting_payout",
      bonusMinor: 15_000,
      payoutAt: DUE,
    });
  });

  it("is refunded while still held once a refund took the bonus", () => {
    expect(
      describeReferralFriend(paidProgress({ friendBonusMinor: 0 }))
    ).toEqual({ status: "refunded", ...none });
  });

  it("is paid with what the inviter got", () => {
    const settled = paidProgress({
      referrerSettledAt: DUE,
      referrerOutcome: "paid",
      referrerBonusMinor: 7500,
    });

    expect(describeReferralFriend(settled)).toEqual({
      status: "paid",
      bonusMinor: 7500,
      payoutAt: null,
    });
  });

  it.each([
    ["refunded", "refunded"],
    ["limit", "limit"],
    ["unavailable", "not_counted"],
  ] as const)("words a payout settled as %s as %s", (outcome, status) => {
    const settled = paidProgress({
      referrerSettledAt: DUE,
      referrerOutcome: outcome,
    });

    expect(describeReferralFriend(settled)).toEqual({ status, ...none });
  });

  it("is over the limit while held, with no amount or date", () => {
    expect(
      describeReferralFriend(paidProgress({ isOverMonthlyLimit: true }))
    ).toEqual({ status: "limit", ...none });
  });

  it("never counts a blocked row", () => {
    expect(
      describeReferralFriend(paidProgress({ blockedReason: "device" }))
    ).toEqual({ status: "not_counted", ...none });
  });
});
