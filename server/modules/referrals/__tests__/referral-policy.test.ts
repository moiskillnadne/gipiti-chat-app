import { describe, expect, it } from "vitest";

import {
  calculateReferrerDueAt,
  decideReferralBlock,
  decideReferrerPayout,
} from "@/server/modules/referrals/referral-policy";

const DEVICE = "22222222-2222-4222-8222-222222222222";
const OTHER_DEVICE = "33333333-3333-4333-8333-333333333333";

describe("decideReferralBlock", () => {
  it.each([
    ["same_mailbox", null, null, "same_mailbox"],
    ["device", null, null, "device"],
    [null, DEVICE, DEVICE, "device"],
    ["address", DEVICE, DEVICE, "device"],
    ["address", DEVICE, OTHER_DEVICE, null],
    [null, DEVICE, OTHER_DEVICE, null],
    [null, null, null, null],
  ])(
    "for reason %s, devices %s and %s answers %s",
    (friendWithheldReason, friendDeviceId, referrerDeviceId, expected) => {
      expect(
        decideReferralBlock({
          friendWithheldReason,
          friendDeviceId,
          referrerDeviceId,
        })
      ).toBe(expected);
    }
  );
});

describe("decideReferrerPayout", () => {
  const payable = {
    remainingPaymentMinor: 99_900,
    isReferrerPayable: true,
    paidFriendsInMonth: 0,
  };

  it("pays the share of what is left of the payment", () => {
    expect(decideReferrerPayout(payable)).toEqual({
      outcome: "paid",
      bonusMinor: 15_000,
    });
  });

  it.each([
    [{ remainingPaymentMinor: 49_900 }, "refunded"],
    [{ isReferrerPayable: false }, "unavailable"],
    [{ paidFriendsInMonth: 20 }, "limit"],
  ])("pays nothing for %o", (change, outcome) => {
    expect(decideReferrerPayout({ ...payable, ...change })).toEqual({
      outcome,
      bonusMinor: 0,
    });
  });

  it("still pays the twentieth friend of a month", () => {
    expect(
      decideReferrerPayout({ ...payable, paidFriendsInMonth: 19 }).outcome
    ).toBe("paid");
  });
});

describe("calculateReferrerDueAt", () => {
  it("is seven days after the payment", () => {
    expect(calculateReferrerDueAt(new Date("2030-01-28T10:00:00Z"))).toEqual(
      new Date("2030-02-04T10:00:00Z")
    );
  });
});
