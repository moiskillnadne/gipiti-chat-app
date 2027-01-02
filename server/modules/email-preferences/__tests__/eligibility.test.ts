import { describe, expect, it } from "vitest";

import {
  isEligibleForLetters,
  isLettersAccount,
  type LettersAccountFacts,
} from "@/server/modules/email-preferences/eligibility";
import { maskAddress } from "@/server/modules/email-preferences/mask-address";

const CONFIRMED: LettersAccountFacts = {
  deletedAt: null,
  emailVerified: true,
  signupBonusWithheldReason: null,
};

describe("who may get letters", () => {
  it("is a confirmed account", () => {
    expect(isLettersAccount(CONFIRMED)).toBe(true);
    expect(isEligibleForLetters(CONFIRMED)).toBe(true);
  });

  it("offers an unconfirmed one but sends it nothing", () => {
    const account = { ...CONFIRMED, emailVerified: false };

    expect(isLettersAccount(account)).toBe(true);
    expect(isEligibleForLetters(account)).toBe(false);
  });

  it.each([
    ["no account", null],
    ["a deleted account", { ...CONFIRMED, deletedAt: new Date() }],
    [
      "a withheld welcome bonus",
      { ...CONFIRMED, signupBonusWithheldReason: "ip_limit" as const },
    ],
  ])("is not %s", (_name, account) => {
    expect(isLettersAccount(account)).toBe(false);
    expect(isEligibleForLetters(account)).toBe(false);
  });
});

describe("maskAddress", () => {
  it.each([
    ["anna@example.test", "a•••@example.test"],
    ["a@example.test", "a•••@example.test"],
    ["not-an-address", "•••"],
    ["@example.test", "•••"],
  ])("%s becomes %s", (email, masked) => {
    expect(maskAddress(email)).toBe(masked);
  });
});
