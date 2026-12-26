"use client";

import { useState } from "react";
import type { TransactionSourceFilter } from "@/client/shared/api/swr-keys";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";
import { DayGroups } from "../../_components/day-groups";
import { DaysSkeleton } from "../../_components/days-skeleton";
import { LoadError } from "../../_components/load-error";
import { LoadingStatus } from "../../_components/loading-status";
import { SourceFilter } from "../../_components/source-filter";
import { useFocusNewRows } from "../../_components/use-focus-new-rows";
import type { SpendingFilterValue } from "../../_lib/build-day-groups";
import { buildOperationGroups } from "../_lib/build-operation-groups";
import { useOperations } from "./use-operations";

const EMPTY_KEY = { all: "empty", chat: "emptyChat", api: "emptyApi" } as const;

/** Every change of the balance, newest first. */
export function OperationsList({
  isApiFilterEnabled,
  minorUnits,
}: {
  isApiFilterEnabled: boolean;
  minorUnits: number;
}) {
  const t = useTranslations("account.operations");
  const tDays = useTranslations("account.spending");
  const [filter, setFilter] = useState<SpendingFilterValue>("all");
  const source: TransactionSourceFilter = filter === "all" ? null : filter;
  const operations = useOperations(source);
  const { items, isLoaded, error } = operations;
  const groups = buildOperationGroups(items, {
    isApiFilter: filter === "api",
    minorUnits,
    now: new Date(),
    t,
    tDays,
  });
  const { listRef, rememberRows } = useFocusNewRows({
    hasMore: operations.hasMore,
    rowCount: items.length,
  });

  const loadMore = (): void => {
    if (operations.isLoadingMore) {
      return;
    }
    rememberRows();
    operations.loadMore();
  };

  return (
    <div className="flex flex-col gap-5" ref={listRef}>
      <LoadingStatus
        isLoading={
          (!isLoaded && error === undefined) || operations.isLoadingMore
        }
      />
      {isApiFilterEnabled && (
        <SourceFilter
          label={t("filterLabel")}
          onChange={setFilter}
          value={filter}
        />
      )}
      {!isLoaded && error === undefined && <DaysSkeleton />}
      {isLoaded && items.length === 0 && (
        <p className="py-10 text-center text-ink-3 text-sm">
          {t(EMPTY_KEY[filter])}
        </p>
      )}
      <DayGroups groups={groups} />
      {error !== undefined && (
        <LoadError
          error={error}
          onRetry={operations.retry}
          title={t("loadError")}
        />
      )}
      {operations.hasMore && error === undefined && (
        <Button
          aria-busy={operations.isLoadingMore}
          className="min-h-11"
          onClick={loadMore}
          size="lg"
          variant="outline"
        >
          {operations.isLoadingMore ? tDays("loading") : tDays("showMore")}
        </Button>
      )}
    </div>
  );
}
