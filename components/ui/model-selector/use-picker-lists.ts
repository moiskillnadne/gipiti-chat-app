"use client";

import { useMemo } from "react";

import type { ChatModel } from "@/lib/ai/models";
import { buildHomeList } from "@/lib/model-picker/home-list";
import {
  buildMainList,
  buildOldList,
  describeOldVersionsEntry,
  type ModelKind,
  type OldVersionsEntry,
  type PickerModelRow,
  type PickerSort,
  type SearchResults,
  searchModels,
} from "@/lib/model-picker/picker-rows";

type UsePickerListsArgs = {
  models: readonly ChatModel[];
  tab: ModelKind;
  sort: PickerSort;
  query: string;
  selectedId: string;
  /** The selection the short list was built for. */
  homeSelectedId: string;
  getName: (model: ChatModel) => string;
};

type PickerLists = {
  homeRows: PickerModelRow[];
  mainRows: PickerModelRow[];
  oldRows: PickerModelRow[];
  oldEntry: OldVersionsEntry | null;
  search: SearchResults;
};

/** Every list the panel shows, derived from the models and the picker state. */
export function usePickerLists({
  models,
  tab,
  sort,
  query,
  selectedId,
  homeSelectedId,
  getName,
}: UsePickerListsArgs): PickerLists {
  // Only text models have speed and price to sort by.
  const effectiveSort = tab === "text" ? sort : "popular";

  const homeRows = useMemo(
    () => buildHomeList({ models, kind: tab, selectedId: homeSelectedId }),
    [models, tab, homeSelectedId]
  );
  const mainRows = useMemo(
    () => buildMainList({ models, kind: tab, sort: effectiveSort }),
    [models, tab, effectiveSort]
  );
  const oldRows = useMemo(
    () => buildOldList({ models, kind: tab, sort: effectiveSort }),
    [models, tab, effectiveSort]
  );
  const oldEntry = useMemo(
    () => describeOldVersionsEntry({ models, kind: tab, selectedId }),
    [models, tab, selectedId]
  );

  return {
    homeRows,
    mainRows,
    oldRows,
    oldEntry,
    search: searchModels({ models, query, getName }),
  };
}
