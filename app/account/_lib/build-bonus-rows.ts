import {
  EMAIL_CONFIRM_BONUS_MAJOR_UNITS,
  ONBOARDING_QUIZ_BONUS_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { formatCurrency, majorToMinorUnits } from "@/lib/billing/money";
import type { TranslateFn } from "@/lib/i18n/translate";
import type { HomeNotices } from "./home-notices";

export type BonusRows = {
  /** "Можно получить ещё 150 ₽"; null when no bonus is offered. */
  heading: string | null;
  /** `amountText` is null when the row promises nothing. */
  email: { amountText: string | null } | null;
  quiz: {
    isLocked: boolean;
    /** The amount as the quiz wizard takes it, e.g. "50 ₽". */
    bonusText: string;
    amountText: string;
  } | null;
};

/** The rows that invite to the new-user bonuses, with their amounts. */
export const buildBonusRows = ({
  notices,
  currencyCode,
  minorUnits,
  t,
}: {
  notices: Pick<HomeNotices, "emailRow" | "quizRow">;
  currencyCode: string;
  minorUnits: number;
  /** Scoped to the `account` namespace. */
  t: TranslateFn;
}): BonusRows | null => {
  const { emailRow, quizRow } = notices;
  if (!(emailRow || quizRow)) {
    return null;
  }

  const format = (majorUnits: number): string =>
    formatCurrency(
      majorToMinorUnits(majorUnits, minorUnits),
      currencyCode,
      minorUnits
    );
  const toAmountText = (majorUnits: number): string =>
    t("bonus.amount", { amount: format(majorUnits) });

  const offeredTotal =
    (emailRow?.hasBonus ? EMAIL_CONFIRM_BONUS_MAJOR_UNITS : 0) +
    (quizRow ? ONBOARDING_QUIZ_BONUS_MAJOR_UNITS : 0);

  return {
    heading:
      offeredTotal > 0
        ? t("bonus.heading", { amount: format(offeredTotal) })
        : null,
    email: emailRow
      ? {
          amountText: emailRow.hasBonus
            ? toAmountText(EMAIL_CONFIRM_BONUS_MAJOR_UNITS)
            : null,
        }
      : null,
    quiz: quizRow
      ? {
          isLocked: quizRow === "locked",
          bonusText: format(ONBOARDING_QUIZ_BONUS_MAJOR_UNITS),
          amountText: toAmountText(ONBOARDING_QUIZ_BONUS_MAJOR_UNITS),
        }
      : null,
  };
};
