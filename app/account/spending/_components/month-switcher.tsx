"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "@/lib/i18n/translate";
import { formatMonthTitle, hasEarlierMonth } from "../_lib/month";

// `aria-disabled` rather than `disabled`: the button that just reached the end
// keeps the focus.
const BUTTON_CLASS =
  "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[12px] border border-rule bg-card aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:text-ink-3 aria-disabled:opacity-50";

export function MonthSwitcher({
  month,
  currentMonth,
  firstMonth,
  hasFailed,
  onChange,
}: {
  month: string;
  currentMonth: string;
  /** Undefined while unknown, null for an account that never spent. */
  firstMonth: string | null | undefined;
  hasFailed: boolean;
  onChange: (delta: number) => void;
}) {
  const t = useTranslations("account.spending");
  const hasPrevious = hasEarlierMonth(month, firstMonth, hasFailed);
  const hasNext = month < currentMonth;

  return (
    <div className="lg:-top-1 flex items-center justify-between gap-4 lg:absolute lg:right-0">
      <button
        aria-disabled={!hasPrevious}
        aria-label={t("previousMonth")}
        className={BUTTON_CLASS}
        onClick={() => hasPrevious && onChange(-1)}
        type="button"
      >
        <ChevronLeft aria-hidden className="size-5" />
      </button>
      <p
        aria-live="polite"
        className="min-w-[8.5rem] text-center font-medium text-base"
        data-testid="spending-month"
      >
        {formatMonthTitle(month, currentMonth)}
      </p>
      <button
        aria-disabled={!hasNext}
        aria-label={t("nextMonth")}
        className={BUTTON_CLASS}
        onClick={() => hasNext && onChange(1)}
        type="button"
      >
        <ChevronRight aria-hidden className="size-5" />
      </button>
    </div>
  );
}
