"use client";

import { useState } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import type { SpendingFilterValue } from "../_lib/build-day-groups";
import { formatMonthName } from "../_lib/month";
import { DaysSkeleton } from "./days-skeleton";
import { LoadError } from "./load-error";
import { MonthSwitcher } from "./month-switcher";
import { SourceFilter } from "./source-filter";
import { SpendingDays } from "./spending-days";
import { SpendingSummary, SpendingSummarySkeleton } from "./spending-summary";
import { useMonthlySpending } from "./use-monthly-spending";
import { useSpendingMonth } from "./use-spending-month";

const STALE_CLASS = "opacity-50 motion-safe:transition-opacity";

/** «Расходы» of one month: the total by type, then day by day. */
export function SpendingSection({
  isApiFilterEnabled,
  minorUnits,
}: {
  isApiFilterEnabled: boolean;
  minorUnits: number;
}) {
  const t = useTranslations("account.spending");
  const { month, currentMonth, shift } = useSpendingMonth();
  const { summary, days } = useMonthlySpending(month);
  const [filter, setFilter] = useState<SpendingFilterValue>("all");
  const isEmpty = summary.data?.total.amountMinor === 0;

  return (
    <div className="flex flex-col gap-5 lg:gap-7">
      <MonthSwitcher
        currentMonth={currentMonth}
        firstMonth={summary.data?.firstMonth ?? null}
        month={month}
        onChange={shift}
      />
      {summary.error !== undefined && (
        <LoadError
          error={summary.error}
          onRetry={summary.retry}
          title={t("summaryError")}
        />
      )}
      {!summary.data && summary.error === undefined && (
        <SpendingSummarySkeleton />
      )}
      {summary.data && !isEmpty && (
        <div
          aria-busy={summary.isStale}
          className={cn(summary.isStale && STALE_CLASS)}
        >
          <SpendingSummary
            currentMonth={currentMonth}
            minorUnits={minorUnits}
            spending={summary.data}
          />
        </div>
      )}
      {summary.data && isEmpty && (
        <div className="flex flex-col gap-1 rounded-[16px] border border-rule bg-card px-4 py-10 text-center">
          <p className="text-base">
            {summary.data.month === currentMonth
              ? t("emptyCurrent")
              : t("emptyPast", {
                  month: formatMonthName(summary.data.month, currentMonth),
                })}
          </p>
          <p className="text-ink-3 text-sm">{t("emptyHint")}</p>
        </div>
      )}
      {!isEmpty && (
        <>
          {isApiFilterEnabled && (
            <SourceFilter onChange={setFilter} value={filter} />
          )}
          {days.error !== undefined && (
            <LoadError
              error={days.error}
              onRetry={days.retry}
              title={t("daysError")}
            />
          )}
          {!days.data && days.error === undefined && <DaysSkeleton />}
          {days.data && (
            <div
              aria-busy={days.isStale}
              className={cn(days.isStale && STALE_CLASS)}
            >
              <SpendingDays
                filter={filter}
                key={days.data.month}
                minorUnits={minorUnits}
                spending={days.data}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
