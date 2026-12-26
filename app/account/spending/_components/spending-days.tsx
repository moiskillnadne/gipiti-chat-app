"use client";

import { useState } from "react";
import type { SpendingDaysDto } from "@/client/shared/api/types";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";
import {
  buildDayGroups,
  filterDays,
  type SpendingFilterValue,
} from "../_lib/build-day-groups";
import { DayGroups } from "./day-groups";
import { useFocusNewRows } from "./use-focus-new-rows";

const DAYS_PER_STEP = 10;

/** The month day by day, ten days at first. */
export function SpendingDays({
  spending,
  filter,
  minorUnits,
}: {
  spending: SpendingDaysDto;
  filter: SpendingFilterValue;
  minorUnits: number;
}) {
  const t = useTranslations("account.spending");
  const [visibleCount, setVisibleCount] = useState(DAYS_PER_STEP);
  const days = filterDays(spending.days, filter);
  const groups = buildDayGroups({
    days: days.slice(0, visibleCount),
    now: new Date(),
    minorUnits,
    t,
  });
  const hasMore = days.length > visibleCount;
  const { listRef, rememberRows } = useFocusNewRows({
    hasMore,
    rowCount: groups.reduce((count, group) => count + group.rows.length, 0),
  });

  const showMore = (): void => {
    rememberRows();
    setVisibleCount(visibleCount + DAYS_PER_STEP);
  };

  return (
    <div className="flex flex-col gap-5" ref={listRef}>
      {/* A cut month cannot say there was nothing. */}
      {days.length === 0 && filter !== "all" && !spending.isTruncated && (
        <p className="py-6 text-center text-ink-3 text-sm">
          {t(`emptyFilter.${filter}`)}
        </p>
      )}
      <DayGroups groups={groups} />
      {hasMore && (
        <Button
          className="min-h-11"
          onClick={showMore}
          size="lg"
          variant="outline"
        >
          {t("showMore")}
        </Button>
      )}
      {spending.isTruncated && (
        <p className="px-4 text-ink-3 text-sm leading-[1.45]">
          {t("truncated")}
        </p>
      )}
    </div>
  );
}
