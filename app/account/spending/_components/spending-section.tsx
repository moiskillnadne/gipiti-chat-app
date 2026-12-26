"use client";

import { useState } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { filterDays, type SpendingFilterValue } from "../_lib/build-day-groups";
import { formatMonthName } from "../_lib/month";
import { DaysSkeleton } from "./days-skeleton";
import { LoadError } from "./load-error";
import { LoadingStatus } from "./loading-status";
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
  // The last one a read told, so that a failed month keeps the way back.
  const [firstMonth, setFirstMonth] = useState<string | null>();
  if (summary.data && summary.data.firstMonth !== firstMonth) {
    setFirstMonth(summary.data.firstMonth);
  }

  // «Nothing» of the month before must not stand under the new one's name.
  const shownSummary =
    summary.isStale && summary.data?.total.amountMinor === 0
      ? undefined
      : summary.data;
  const shownDays =
    days.isStale && filterDays(days.data?.days ?? [], filter).length === 0
      ? undefined
      : days.data;
  const isEmpty = shownSummary?.total.amountMinor === 0;
  const isLoading =
    (!shownSummary && summary.error === undefined) ||
    (!(shownDays || isEmpty) && days.error === undefined);

  return (
    <div className="flex flex-col gap-5 lg:gap-7">
      <MonthSwitcher
        currentMonth={currentMonth}
        firstMonth={firstMonth}
        hasFailed={summary.error !== undefined}
        month={month}
        onChange={shift}
      />
      <LoadingStatus isLoading={isLoading} />
      {summary.error !== undefined && (
        <LoadError
          error={summary.error}
          onRetry={summary.retry}
          title={t("summaryError")}
        />
      )}
      {!shownSummary && summary.error === undefined && (
        <SpendingSummarySkeleton />
      )}
      {shownSummary && !isEmpty && (
        <div
          aria-busy={summary.isStale}
          className={cn(summary.isStale && STALE_CLASS)}
        >
          <SpendingSummary
            currentMonth={currentMonth}
            minorUnits={minorUnits}
            spending={shownSummary}
          />
        </div>
      )}
      {shownSummary && isEmpty && (
        <div className="flex flex-col gap-1 rounded-[16px] border border-rule bg-card px-4 py-10 text-center">
          <p className="text-base">
            {shownSummary.month === currentMonth
              ? t("emptyCurrent")
              : t("emptyPast", {
                  month: formatMonthName(shownSummary.month, currentMonth),
                })}
          </p>
          {shownSummary.month === currentMonth && (
            <p className="text-ink-3 text-sm">{t("emptyHint")}</p>
          )}
        </div>
      )}
      {!isEmpty && (
        <>
          {isApiFilterEnabled && (
            <SourceFilter
              label={t("filter.label")}
              onChange={setFilter}
              value={filter}
            />
          )}
          {days.error !== undefined && (
            <LoadError
              error={days.error}
              onRetry={days.retry}
              title={t("daysError")}
            />
          )}
          {!shownDays && days.error === undefined && <DaysSkeleton />}
          {shownDays && (
            <div
              aria-busy={days.isStale}
              className={cn(days.isStale && STALE_CLASS)}
            >
              <SpendingDays
                filter={filter}
                key={shownDays.month}
                minorUnits={minorUnits}
                spending={shownDays}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
