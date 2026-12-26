import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";

export type HomeNotices = {
  isPastDue: boolean;
  isCancelled: boolean;
  isLow: boolean;
  /** Null when the email is verified (or unknown): no row. */
  emailRow: { hasBonus: boolean } | null;
  /** `locked` is the invitation shown before the email is confirmed. */
  quizRow: "open" | "locked" | null;
  showsWithheldNotice: boolean;
};

/**
 * What the account home shows besides the balance. The email, quiz and
 * withheld-bonus rules are those of the old balance page.
 */
export const resolveHomeNotices = ({
  state,
  totalMinor,
  isSignupBonusWithheld,
  isEmailVerified,
  hasEmail,
  isQuizCompleted,
}: {
  state: BalanceViewState;
  totalMinor: number;
  isSignupBonusWithheld: boolean;
  isEmailVerified: boolean;
  hasEmail: boolean;
  isQuizCompleted: boolean;
}): HomeNotices => {
  const isQuizOffered = !(isSignupBonusWithheld || isQuizCompleted);
  let quizRow: HomeNotices["quizRow"] = null;
  if (isQuizOffered) {
    quizRow = isEmailVerified ? "open" : "locked";
  }

  return {
    isPastDue: state === "past_due",
    isCancelled: state === "cancelled",
    // At or below zero the balance already says that nothing works.
    isLow: state === "low" && totalMinor > 0,
    emailRow:
      !isEmailVerified && hasEmail
        ? { hasBonus: !isSignupBonusWithheld }
        : null,
    quizRow,
    showsWithheldNotice: isSignupBonusWithheld && !isEmailVerified,
  };
};
