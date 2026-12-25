"use client";

import { useModel } from "@/contexts/model-context";
import { getModelKind } from "@/lib/model-picker/picker-rows";

import { HomeView } from "./home-view";
import { PickerAllView, PickerOldView, PickerSearchView } from "./picker-views";
import { SettingView } from "./setting-view";
import { useCurrentModelSettings } from "./use-current-model-settings";
import type { useModelSelector } from "./use-model-selector";
import type { usePickerLists } from "./use-picker-lists";

type PickerScreenProps = {
  isPhone: boolean;
  state: ReturnType<typeof useModelSelector>;
  lists: ReturnType<typeof usePickerLists>;
  onBack: () => void;
  onSelectModel: (modelId: string) => void;
};

/** The menu's current screen. */
export function PickerScreen({
  isPhone,
  state,
  lists,
  onBack,
  onSelectModel,
}: PickerScreenProps) {
  const { currentModelId, isModelLocked } = useModel();
  const settings = useCurrentModelSettings();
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
        settings={tab === getModelKind(currentModelId) ? settings : null}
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

  if (query.trim() !== "") {
    return (
      <PickerSearchView {...shared} query={query} results={lists.search} />
    );
  }
  if (view === "all") {
    return (
      <PickerAllView
        {...shared}
        oldEntry={lists.oldEntry}
        onOpenOld={() => goTo("old")}
        onTabChange={state.setTab}
        rows={lists.mainRows}
      />
    );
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
