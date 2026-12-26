import type { SpendingDto } from "@/client/shared/api/types";
import { Skeleton } from "@/components/ui/skeleton";
import { currencySymbol, splitMoney } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { MoneyFigure } from "../../_components/money-figure";
import { buildTypeBars } from "../_lib/build-type-bars";
import { formatFirstOfMonth, formatMonthName } from "../_lib/month";

const SUMMARY_CLASS =
  "flex flex-col gap-5 px-1 lg:grid lg:grid-cols-2 lg:items-center lg:gap-8";
const SKELETON_BARS = [1, 2, 3, 4, 5];

export function SpendingSummarySkeleton() {
  return (
    <div aria-busy className={SUMMARY_CLASS} data-testid="spending-loading">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-14 w-48" />
        <Skeleton className="h-5 w-40" />
      </div>
      <div className="flex flex-col gap-3">
        {SKELETON_BARS.map((key) => (
          <Skeleton className="h-5 w-full" key={key} />
        ))}
      </div>
    </div>
  );
}

/** The month's total and what it was spent on. */
export function SpendingSummary({
  spending,
  currentMonth,
  minorUnits,
}: {
  spending: SpendingDto;
  currentMonth: string;
  minorUnits: number;
}) {
  const t = useTranslations("account.spending");
  const { total, month } = spending;
  const bars = buildTypeBars(spending.byType, minorUnits, t);
  const caption =
    month === currentMonth
      ? t("spentSince", { date: formatFirstOfMonth(month) })
      : t("spentIn", { month: formatMonthName(month, currentMonth) });

  return (
    <section className={SUMMARY_CLASS} data-testid="spending-summary">
      <div className="flex flex-col gap-2">
        <MoneyFigure
          {...splitMoney(total.amountMinor, minorUnits)}
          size="section"
          symbol={currencySymbol(total.currencyCode)}
        />
        <p className="text-ink-3 text-sm">{caption}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {bars.map((bar) => (
          <li className="flex items-center gap-2.5 text-sm" key={bar.type}>
            <span className="w-[76px] shrink-0 text-ink-2">{bar.label}</span>
            <span aria-hidden className="min-w-0 flex-1">
              <span
                className="block h-2.5 min-w-1 rounded-r-[4px] bg-ink"
                style={{ width: `${bar.widthPercent}%` }}
              />
            </span>
            <span className="whitespace-nowrap tabular-nums">
              {bar.amountText}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
