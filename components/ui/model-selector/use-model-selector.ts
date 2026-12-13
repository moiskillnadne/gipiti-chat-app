"use client";

import { useCallback, useState } from "react";

import {
  type ModelKind,
  type PickerSort,
  type SortColumn,
  nextSortForHeader,
} from "@/lib/model-picker/picker-rows";

export type PickerView = "main" | "old";

/**
 * The picker's own state: tab, sort, view and query. The panel is mounted per
 * opening, so every opening starts from `initialTab` with nothing else set.
 */
export function useModelSelector(initialTab: ModelKind) {
  const [tab, setTab] = useState<ModelKind>(initialTab);
  const [sort, setSort] = useState<PickerSort>("popular");
  const [view, setView] = useState<PickerView>("main");
  const [query, setQuery] = useState("");

  const sortByColumn = useCallback((column: SortColumn) => {
    setSort((current) => nextSortForHeader(column, current));
  }, []);

  const resetSort = useCallback(() => setSort("popular"), []);
  const openOldView = useCallback(() => setView("old"), []);
  const closeOldView = useCallback(() => setView("main"), []);

  return {
    tab,
    setTab,
    sort,
    sortByColumn,
    resetSort,
    view,
    openOldView,
    closeOldView,
    query,
    setQuery,
  };
}
