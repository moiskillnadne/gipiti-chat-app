"use client";

import { useCallback, useState } from "react";

import {
  type ModelKind,
  type PickerSort,
  type SortColumn,
  nextSortForHeader,
} from "@/lib/model-picker/picker-rows";
import {
  getViewDirection,
  type PickerView,
} from "@/lib/model-picker/picker-view";

type Navigation = {
  view: PickerView;
  /** The screen before this one; null right after the opening. */
  previousView: PickerView | null;
  direction: 1 | -1;
};

/**
 * The picker's own state: tab, sort, view and query. The panel is mounted per
 * opening, so every opening starts from the initial tab and view with nothing
 * else set.
 */
export function useModelSelector(
  initialTab: ModelKind,
  initialView: PickerView
) {
  const [tab, setTab] = useState<ModelKind>(initialTab);
  const [sort, setSort] = useState<PickerSort>("popular");
  const [navigation, setNavigation] = useState<Navigation>({
    view: initialView,
    previousView: null,
    direction: 1,
  });
  const [query, setQuery] = useState("");

  const sortByColumn = useCallback((column: SortColumn) => {
    setSort((current) => nextSortForHeader(column, current));
  }, []);

  const resetSort = useCallback(() => setSort("popular"), []);

  const goTo = useCallback((view: PickerView) => {
    setQuery("");
    setNavigation((current) => ({
      view,
      previousView: current.view,
      direction: getViewDirection(current.view, view),
    }));
  }, []);

  return {
    tab,
    setTab,
    sort,
    sortByColumn,
    resetSort,
    ...navigation,
    goTo,
    query,
    setQuery,
  };
}
