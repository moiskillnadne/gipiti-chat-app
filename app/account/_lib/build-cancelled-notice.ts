import {
  buildDiscountResumeNote,
  type DiscountDto,
} from "@/app/account/subscription/_lib/discount-texts";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDateTime } from "@/lib/utils/format-billing";
import { formatExactMoney } from "./format-exact-money";

export type CancelledText = { title: string; body: string };

/** Until when a cancelled subscription works, what burns and what stays. */
export const buildCancelledNotice = ({
  periodEnd,
  subscriptionMinor,
  topupMinor,
  currencyCode,
  minorUnits,
  tCancelled,
  discount,
  tDiscount,
}: {
  periodEnd: Date;
  subscriptionMinor: number;
  topupMinor: number;
  currencyCode: string;
  minorUnits: number;
  /** Scoped to `auth.subscription.balance.banner.cancelled`. */
  tCancelled: TranslateFn;
  /** What a resume keeps of a discount. */
  discount: DiscountDto | null;
  /** Scoped to `account.subscription.discount`. */
  tDiscount: TranslateFn;
}): CancelledText => {
  const format = (amountMinor: number): string =>
    formatExactMoney(amountMinor, currencyCode, minorUnits);
  const sub = format(subscriptionMinor);

  const body =
    topupMinor > 0
      ? tCancelled("body", { sub, topup: format(topupMinor) })
      : tCancelled("bodyNoTopup", { sub });
  const resumeNote = discount
    ? ` ${buildDiscountResumeNote({
        discount,
        periodEnd: periodEnd.toISOString(),
        minorUnits,
        t: tDiscount,
      })}`
    : "";

  return {
    title: tCancelled("title", { date: formatRuDateTime(periodEnd) }),
    body: `${body}${resumeNote}`,
  };
};
