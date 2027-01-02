import { LOW_BALANCE_THRESHOLD_MINOR } from "@/lib/billing/constants";
import type { EmailKind } from "@/server/db/schema";
import type {
  LetterFacts,
  PastLetter,
  TipKind,
} from "@/server/modules/lifecycle-emails/letter-facts";
import {
  moscowDay,
  moscowDaysSince,
} from "@/server/modules/lifecycle-emails/moscow-time";

const MIN_GAP_DAYS = 3;
const MODELS_AFTER_WELCOME_DAYS = 3;
const SAVING_AFTER_MODELS_DAYS = 7;
const LOW_BALANCE_REPEAT_DAYS = 30;
const RENEWAL_SOON_DAYS = 3;
const ACTIVE_WITHIN_DAYS = 14;
const WIN_BACK_AFTER_DAYS = 18;
const WIN_BACK_REPEAT_DAYS = 90;
const WIN_BACK_MIN_BALANCE_MINOR = 1500;
/** The threshold and the prices in the letters are in rubles. */
const LETTERS_CURRENCY = "RUB";

const latestOf = (
  sends: PastLetter[],
  kind: EmailKind
): PastLetter | undefined =>
  sends
    .filter((letter) => letter.kind === kind)
    .sort((first, second) => second.at.getTime() - first.at.getTime())[0];

const isOlderThanDays = (
  letter: PastLetter | undefined,
  days: number,
  now: Date
): boolean => !letter || moscowDaysSince(letter.at, now) > days;

/** What letter 4 waits for, and letter 3 when it comes in its place. */
const isLowBalanceMoment = (
  { lowBalanceSince, balance, nextRenewalAt, lastWroteAt, sends }: LetterFacts,
  now: Date
): boolean => {
  if (!lowBalanceSince || balance?.currencyCode !== LETTERS_CURRENCY) {
    return false;
  }
  // The mark is a run old at most; the balance may be back already.
  if (balance.totalMinor >= LOW_BALANCE_THRESHOLD_MINOR) {
    return false;
  }
  const isAnswered = sends.some(
    ({ kind, at }) =>
      (kind === "saving" || kind === "low_balance") && at >= lowBalanceSince
  );
  const isRenewingSoon =
    nextRenewalAt !== null &&
    moscowDay(nextRenewalAt) - moscowDay(now) <= RENEWAL_SOON_DAYS;
  const isActive =
    lastWroteAt !== null &&
    moscowDaysSince(lastWroteAt, now) <= ACTIVE_WITHIN_DAYS;

  return !isAnswered && !isRenewingSoon && isActive;
};

const isModelsDue = (
  { sends, consentedAt }: LetterFacts & { consentedAt: Date },
  now: Date
): boolean => {
  if (latestOf(sends, "models") || moscowDaysSince(consentedAt, now) < 1) {
    return false;
  }
  const welcome = latestOf(sends, "welcome");

  return (
    !welcome || moscowDaysSince(welcome.at, now) >= MODELS_AFTER_WELCOME_DAYS
  );
};

const isSavingDue = ({ sends }: LetterFacts, now: Date): boolean => {
  const models = latestOf(sends, "models");

  return (
    !latestOf(sends, "saving") &&
    models !== undefined &&
    moscowDaysSince(models.at, now) >= SAVING_AFTER_MODELS_DAYS
  );
};

const isWinBackDue = (
  { sends, lastWroteAt, balance }: LetterFacts,
  now: Date
): boolean => {
  if (!lastWroteAt || moscowDaysSince(lastWroteAt, now) < WIN_BACK_AFTER_DAYS) {
    return false;
  }
  const previous = latestOf(sends, "win_back");
  const isSentThisBreak = previous !== undefined && previous.at >= lastWroteAt;

  return (
    !isSentThisBreak &&
    isOlderThanDays(previous, WIN_BACK_REPEAT_DAYS, now) &&
    latestOf(sends, "models") !== undefined &&
    latestOf(sends, "saving") !== undefined &&
    balance?.currencyCode === LETTERS_CURRENCY &&
    balance.totalMinor >= WIN_BACK_MIN_BALANCE_MINOR
  );
};

/**
 * The letter of 2-5 that is due to the account now, if any. The hour of the day
 * and the daily limit are the caller's.
 */
export const chooseLetter = (facts: LetterFacts, now: Date): TipKind | null => {
  const { consentedAt, sends, seriesStartedAt } = facts;
  if (!(facts.isEligible && facts.isFlagOn && consentedAt) || facts.isStopped) {
    return null;
  }
  const isTooSoon = sends.some(
    ({ at }) => moscowDaysSince(at, now) < MIN_GAP_DAYS
  );
  // A welcome letter that still waits for its turn goes first.
  const isWelcomeWaiting =
    seriesStartedAt !== null && !latestOf(sends, "welcome");
  if (isTooSoon || isWelcomeWaiting) {
    return null;
  }

  if (isLowBalanceMoment(facts, now)) {
    if (!latestOf(sends, "saving")) {
      return "saving";
    }
    if (
      isOlderThanDays(
        latestOf(sends, "low_balance"),
        LOW_BALANCE_REPEAT_DAYS,
        now
      )
    ) {
      return "low_balance";
    }
  }
  if (isModelsDue({ ...facts, consentedAt }, now)) {
    return "models";
  }
  if (isSavingDue(facts, now)) {
    return "saving";
  }

  return isWinBackDue(facts, now) ? "win_back" : null;
};

/**
 * Letter 1: not yet tried for an account whose series has started. Not to an
 * address that is dead or has called us spam.
 */
export const isWelcomeDue = (facts: LetterFacts): boolean =>
  facts.isEligible &&
  facts.isFlagOn &&
  !facts.isStopped &&
  facts.seriesStartedAt !== null &&
  !latestOf(facts.sends, "welcome");
