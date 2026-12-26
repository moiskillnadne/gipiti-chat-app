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
}: {
  periodEnd: Date;
  subscriptionMinor: number;
  topupMinor: number;
  currencyCode: string;
  minorUnits: number;
  /** Scoped to `auth.subscription.balance.banner.cancelled`. */
  tCancelled: TranslateFn;
}): CancelledText => {
  const format = (amountMinor: number): string =>
    formatExactMoney(amountMinor, currencyCode, minorUnits);
  const sub = format(subscriptionMinor);

  return {
    title: tCancelled("title", { date: formatRuDateTime(periodEnd) }),
    body:
      topupMinor > 0
        ? tCancelled("body", { sub, topup: format(topupMinor) })
        : tCancelled("bodyNoTopup", { sub }),
  };
};
