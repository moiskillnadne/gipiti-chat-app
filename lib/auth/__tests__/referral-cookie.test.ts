import { describe, expect, it } from "vitest";

import { parseReferralCode } from "@/lib/auth/referral-cookie";

describe("parseReferralCode", () => {
  it("accepts a code as the database generates it", () => {
    expect(parseReferralCode("0a1b2c3d4e")).toBe("0a1b2c3d4e");
  });

  it.each([
    undefined,
    "",
    "0a1b2c3d4",
    "0a1b2c3d4e5",
    "0A1B2C3D4E",
    "zzzzzzzzzz",
    "0a1b2c3d4 ",
  ])("refuses %s", (value) => {
    expect(parseReferralCode(value)).toBeNull();
  });
});
