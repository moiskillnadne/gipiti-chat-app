import { describe, expect, it } from "vitest";
import {
  decideSignupBonus,
  SIGNUP_BONUS_ACCOUNTS_PER_ADDRESS,
} from "@/server/modules/auth/signup-bonus-policy";

const clean = {
  hasSameMailbox: false,
  hasDeviceAccount: false,
  eligibleAddressAccounts: 0,
  isAddressCheckable: true,
};

describe("decideSignupBonus", () => {
  it("grants when nothing matches", () => {
    expect(decideSignupBonus(clean)).toEqual({
      isWithheld: false,
      reason: null,
    });
  });

  it("grants below the address limit", () => {
    expect(
      decideSignupBonus({
        ...clean,
        eligibleAddressAccounts: SIGNUP_BONUS_ACCOUNTS_PER_ADDRESS - 1,
      }).isWithheld
    ).toBe(false);
  });

  it("withholds at the address limit", () => {
    expect(
      decideSignupBonus({
        ...clean,
        eligibleAddressAccounts: SIGNUP_BONUS_ACCOUNTS_PER_ADDRESS,
      })
    ).toEqual({ isWithheld: true, reason: "address" });
  });

  it("ignores the address count when the address is not checkable", () => {
    expect(
      decideSignupBonus({
        ...clean,
        eligibleAddressAccounts: 50,
        isAddressCheckable: false,
      }).isWithheld
    ).toBe(false);
  });

  it("withholds for a device account", () => {
    expect(decideSignupBonus({ ...clean, hasDeviceAccount: true })).toEqual({
      isWithheld: true,
      reason: "device",
    });
  });

  it("checks the mailbox first, then the device, then the address", () => {
    const everything = {
      hasSameMailbox: true,
      hasDeviceAccount: true,
      eligibleAddressAccounts: 9,
      isAddressCheckable: true,
    };

    expect(decideSignupBonus(everything).reason).toBe("same_mailbox");
    expect(
      decideSignupBonus({ ...everything, hasSameMailbox: false }).reason
    ).toBe("device");
    expect(
      decideSignupBonus({
        ...everything,
        hasSameMailbox: false,
        hasDeviceAccount: false,
      }).reason
    ).toBe("address");
  });
});
