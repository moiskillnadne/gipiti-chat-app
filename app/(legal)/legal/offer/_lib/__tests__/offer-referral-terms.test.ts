import { describe, expect, it, vi } from "vitest";

import { REFERRAL_COOKIE_MAX_AGE_SECONDS } from "@/lib/auth/referral-cookie";
import {
  REFERRAL_BONUS_MAX_MAJOR_UNITS,
  REFERRAL_BONUS_PERCENT,
  REFERRAL_HOLD_DAYS,
  REFERRAL_MIN_PAYMENT_MAJOR_UNITS,
  REFERRAL_MONTHLY_FRIEND_LIMIT,
} from "@/lib/billing/constants";
import { serverMessages as messages } from "@/lib/i18n/server-dictionary";
import { SIGNUP_BONUS_DEVICE_WINDOW_MS } from "@/server/modules/auth/signup-bonus-policy";
import { REFERRAL_FRIEND_LIST_LIMIT } from "@/server/modules/referrals/get-referral-summary";

vi.mock("server-only", () => ({}));

const SECONDS_PER_DAY = 24 * 60 * 60;
const DEVICE_WINDOW_DAYS =
  SIGNUP_BONUS_DEVICE_WINDOW_MS / (SECONDS_PER_DAY * 1000);

const referralClauses = (
  messages as {
    legal: { offer: { sections: { referral: Record<string, string> } } };
  }
).legal.offer.sections.referral;

describe("offer: the referral program", () => {
  // A changed constant needs a new edition of the offer, published in advance.
  it.each([
    [
      "c2",
      `в течение ${REFERRAL_COOKIE_MAX_AGE_SECONDS / SECONDS_PER_DAY} дней`,
    ],
    ["c3", `от ${REFERRAL_MIN_PAYMENT_MAJOR_UNITS} рублей`],
    ["c3", `${REFERRAL_BONUS_PERCENT}% от суммы`],
    ["c3", `не более ${REFERRAL_BONUS_MAX_MAJOR_UNITS} рублей`],
    ["c4", `по истечении ${REFERRAL_HOLD_DAYS} дней`],
    ["c5", `меньше ${REFERRAL_MIN_PAYMENT_MAJOR_UNITS} рублей`],
    ["c6", `за ${REFERRAL_MONTHLY_FRIEND_LIMIT} Приглашённых`],
    ["c7", `за последние ${DEVICE_WINDOW_DAYS} дней`],
    ["c9", `по последним ${REFERRAL_FRIEND_LIST_LIMIT} Приглашённым`],
  ])("states in %s what the code does: %s", (clause, promise) => {
    expect(referralClauses[clause]).toContain(promise);
  });
});
