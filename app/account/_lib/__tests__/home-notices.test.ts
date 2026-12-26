import { describe, expect, it } from "vitest";

import { resolveHomeNotices } from "@/app/account/_lib/home-notices";

type Input = Parameters<typeof resolveHomeNotices>[0];

const VERIFIED: Input = {
  state: "active",
  totalMinor: 100_000,
  isSignupBonusWithheld: false,
  isEmailVerified: true,
  hasEmail: true,
  isQuizCompleted: true,
};

const QUIET = {
  isPastDue: false,
  isCancelled: false,
  isLow: false,
  emailRow: null,
  quizRow: null,
  showsWithheldNotice: false,
};

describe("resolveHomeNotices", () => {
  it.each<[string, Partial<Input>, Partial<typeof QUIET> | object]>([
    ["a settled subscriber", {}, {}],
    ["a low balance", { state: "low" }, { isLow: true }],
    ["a cancelled plan", { state: "cancelled" }, { isCancelled: true }],
    ["a failed payment", { state: "past_due" }, { isPastDue: true }],
    ["no money", { state: "free_zero" }, {}],
    ["a low state at zero", { state: "low", totalMinor: 0 }, {}],
    ["a low state below zero", { state: "low", totalMinor: -500 }, {}],
    [
      "a new user",
      { isEmailVerified: false, isQuizCompleted: false },
      { emailRow: { hasBonus: true }, quizRow: "locked" },
    ],
    [
      "a verified user before the quiz",
      { isQuizCompleted: false },
      { quizRow: "open" },
    ],
    [
      "withheld bonuses, unverified",
      {
        isEmailVerified: false,
        isQuizCompleted: false,
        isSignupBonusWithheld: true,
      },
      { emailRow: { hasBonus: false }, showsWithheldNotice: true },
    ],
    [
      "withheld bonuses, verified",
      { isQuizCompleted: false, isSignupBonusWithheld: true },
      {},
    ],
    [
      "an unverified account with no email",
      { isEmailVerified: false, hasEmail: false },
      {},
    ],
  ])("shows the right notices for %s", (_name, input, expected) => {
    // Act
    const notices = resolveHomeNotices({ ...VERIFIED, ...input });

    // Assert
    expect(notices).toEqual({ ...QUIET, ...expected });
  });
});
