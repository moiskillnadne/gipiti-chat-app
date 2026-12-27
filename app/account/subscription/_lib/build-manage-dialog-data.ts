import type {
  CancelDialogData,
  ResumeDialogData,
} from "@/app/account/subscription/_components/manage-types";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import { formatRuDate, formatRuDayMonth } from "@/lib/utils/format-billing";
import { isPaidPeriodOver } from "./cancel-texts";

/** The strings the cancel and resume dialogs are opened with. */
export const buildManageDialogData = ({
  subscription,
  balance,
  priceText,
  formatAmount,
  now,
}: {
  subscription: SubscriptionDto;
  balance: BalanceDto | null;
  /** The plan price as the page shows it. */
  priceText: string;
  /** How the page shows an amount of the balance. */
  formatAmount: (amountMinor: number) => string;
  now: Date;
}): { cancelData: CancelDialogData; resumeData: ResumeDialogData } => {
  const periodEnd = new Date(subscription.currentPeriodEnd);
  const periodEndFull = formatRuDate(periodEnd);
  // A topup pool at or below zero (API debt) has nothing that "stays".
  const topupMinor = balance?.topup.amountMinor ?? 0;
  const { cardMask } = subscription;
  // The server still calls it active, but there is no access left to promise.
  const isRenewalOverdue =
    subscription.state === "active" && periodEnd.getTime() <= now.getTime();

  return {
    cancelData: {
      dateFull: periodEndFull,
      dateShort: formatRuDayMonth(periodEnd),
      subAmount: formatAmount(balance?.subscription.amountMinor ?? 0),
      topupAmount: topupMinor > 0 ? formatAmount(topupMinor) : null,
      cardMask,
      isPeriodOver:
        isRenewalOverdue ||
        isPaidPeriodOver({ state: subscription.state, periodEnd, now }),
      isRenewalOverdue,
    },
    resumeData: { dateFull: periodEndFull, priceText, cardMask },
  };
};
