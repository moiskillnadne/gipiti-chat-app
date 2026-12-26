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

  return (
    <div className="flex flex-col gap-5">
      {days.length === 0 && filter !== "all" && (
        <p className="py-6 text-center text-ink-3 text-sm">
          {t(`emptyFilter.${filter}`)}
        </p>
      )}
      <DayGroups groups={groups} />
      {days.length > visibleCount && (
        <Button
          className="min-h-11"
          onClick={() => setVisibleCount(visibleCount + DAYS_PER_STEP)}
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
