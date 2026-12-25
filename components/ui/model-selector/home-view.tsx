"use client";

import { ChevronRight, Search } from "lucide-react";

import { SheetCard, SheetRow } from "@/components/ui/bottom-sheet/sheet-card";
import { useIsMac } from "@/hooks/use-is-mac";
import { useTranslations } from "@/lib/i18n/translate";
import type { ModelKind, PickerModelRow } from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

import { HomeList } from "./home-list";
import { HomeSettingsDesktop } from "./home-settings-desktop";
import { HomeSettingsPhone } from "./home-settings-phone";
import { LockedHint } from "./locked-hint";
import type { SettingViewKey } from "./setting-labels";
import { TypeTabs } from "./type-tabs";
import type { CurrentModelSettings } from "./use-current-model-settings";

type HomeViewProps = {
  isPhone: boolean;
  tab: ModelKind;
  rows: readonly PickerModelRow[];
  /** How many current models the tab has. */
  modelCount: number;
  selectedId: string;
  isLocked: boolean;
  /** null on another tab than the current model's. */
  settings: CurrentModelSettings | null;
  onTabChange: (tab: ModelKind) => void;
  onSelect: (modelId: string) => void;
  onOpenAll: () => void;
  onOpenSetting: (view: SettingViewKey) => void;
};

/** The first screen: a short list, the current model's settings, the way to all. */
export function HomeView({
  isPhone,
  tab,
  rows,
  modelCount,
  selectedId,
  isLocked,
  settings,
  onTabChange,
  onSelect,
  onOpenAll,
  onOpenSetting,
}: HomeViewProps) {
  const t = useTranslations("modelList.picker");
  const isMac = useIsMac();

  const list = (
    <HomeList
      hasColumns={tab === "text"}
      isPhone={isPhone}
      onSelect={onSelect}
      rows={rows}
      selectedId={selectedId}
    />
  );

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col overflow-y-auto overscroll-contain",
        isPhone ? "gap-3 px-3.5 pb-(--sheet-bottom-space)" : "p-1.5"
      )}
    >
      <TypeTabs
        className={cn("flex-none", isPhone ? "bg-paper-3" : "mb-1")}
        isPhone={isPhone}
        onChange={onTabChange}
        tab={tab}
      />
      {isPhone ? (
        <>
          <SheetCard className="p-1 [&>*+*]:before:hidden">{list}</SheetCard>
          {settings ? (
            <HomeSettingsPhone onOpen={onOpenSetting} settings={settings} />
          ) : null}
          <SheetCard>
            <SheetRow
              label={t("home.allModels")}
              onClick={onOpenAll}
              opensView="all"
              value={String(modelCount)}
            />
          </SheetCard>
        </>
      ) : (
        <>
          <div className="flex-none">{list}</div>
          <button
            className="flex h-10 w-full flex-none items-center gap-2.5 rounded-[10px] px-3.5 text-left text-[13.5px] text-ink transition-[background-color] duration-150 ease-out hover:bg-paper-2 focus-visible:outline-offset-[-2px]"
            data-picker-opens="all"
            onClick={onOpenAll}
            type="button"
          >
            <Search
              aria-hidden="true"
              className="w-5 flex-none text-ink-2"
              size={15}
              strokeWidth={1.7}
            />
            <span className="flex-1">{t("home.allModels")}</span>
            <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-3">
              <span aria-hidden="true">{isMac ? "⌘ K" : "Ctrl K"}</span>
              <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
            </span>
          </button>
          {settings ? (
            <div className="flex-none">
              <HomeSettingsDesktop settings={settings} />
            </div>
          ) : null}
        </>
      )}
      {isLocked ? <LockedHint isPlain /> : null}
    </div>
  );
}
