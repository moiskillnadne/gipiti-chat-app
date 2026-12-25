"use client";

import type { ForwardedRef } from "react";

import { useModel } from "@/contexts/model-context";
import { getModelKind } from "@/lib/model-picker/picker-rows";

import { BackButton } from "./back-button";
import { HomeView } from "./home-view";
import { PickerAllView, PickerOldView, PickerSearchView } from "./picker-views";
import { SearchInput } from "./search-input";
import { SettingView } from "./setting-view";
import type { CurrentModelSettings } from "./use-current-model-settings";
import type { useModelSelector } from "./use-model-selector";
import type { usePickerLists } from "./use-picker-lists";

type PickerScreenProps = {
  isPhone: boolean;
  state: ReturnType<typeof useModelSelector>;
  lists: ReturnType<typeof usePickerLists>;
  onBack: () => void;
  onSelectModel: (modelId: string) => void;
  /** The model the menu opened on: it decides whether settings show. */
  openingModelId: string;
  settings: CurrentModelSettings;
  searchRef: ForwardedRef<HTMLInputElement>;
};

/** The menu's current screen. */
export function PickerScreen({
  isPhone,
  state,
  lists,
  onBack,
  onSelectModel,
  openingModelId,
  settings,
  searchRef,
}: PickerScreenProps) {
  const { currentModelId, isModelLocked } = useModel();
  const { tab, sort, view, query, goTo } = state;

  if (view === "home") {
    return (
      <HomeView
        isLocked={isModelLocked}
        isPhone={isPhone}
        modelCount={lists.mainRows.length}
        onOpenAll={() => goTo("all")}
        onOpenSetting={goTo}
        onSelect={onSelectModel}
        onTabChange={state.setTab}
        rows={lists.homeRows}
        selectedId={currentModelId}
        settings={tab === getModelKind(openingModelId) ? settings : null}
        tab={tab}
      />
    );
  }

  const shared = {
    isPhone,
    selectedId: currentModelId,
    isLocked: isModelLocked,
    tab,
    sort,
    onSortByColumn: state.sortByColumn,
    onResetSort: state.resetSort,
    onSelect: onSelectModel,
  };

  const searchResults = (
    <PickerSearchView {...shared} query={query} results={lists.search} />
  );
  const isSearching = query.trim() !== "";

  if (view === "all") {
    return (
      <>
        {/* Inside the screen, so that both move as one; the field stays put
            while the list below turns into results. */}
        {isPhone ? null : (
          <SearchInput
            isPhone={false}
            leading={<BackButton backTarget="all" onClick={onBack} />}
            onChange={state.setQuery}
            ref={searchRef}
            value={query}
          />
        )}
        {isSearching ? (
          searchResults
        ) : (
          <PickerAllView
            {...shared}
            oldEntry={lists.oldEntry}
            onOpenOld={() => goTo("old")}
            onTabChange={state.setTab}
            rows={lists.mainRows}
          />
        )}
      </>
    );
  }
  if (isSearching) {
    return searchResults;
  }
  if (view === "old") {
    return <PickerOldView {...shared} onBack={onBack} rows={lists.oldRows} />;
  }
  return (
    <div className="min-h-0 overflow-y-auto px-3.5 pb-(--sheet-bottom-space)">
      <SettingView onPicked={onBack} settings={settings} view={view} />
    </div>
  );
}
