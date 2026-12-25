"use client";

import { AnimatePresence } from "framer-motion";
import {
  forwardRef,
  type MutableRefObject,
  useRef,
  useState,
} from "react";

import { AnimatedHeight } from "@/components/ui/animated-height";
import { ignoreRepeatedClick } from "@/components/ui/bottom-sheet/ignore-repeated-click";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { useViewSettling } from "@/components/ui/bottom-sheet/use-view-settling";
import { ViewFrame } from "@/components/ui/bottom-sheet/view-frame";
import { useModel } from "@/contexts/model-context";
import { useTranslations } from "@/lib/i18n/translate";
import { getModelKind } from "@/lib/model-picker/picker-rows";
import {
  getParentView,
  type PickerView,
} from "@/lib/model-picker/picker-view";
import { cn } from "@/lib/utils";

import { getHeightClassName } from "./panel-layout";
import { PhoneBottomBlock } from "./phone-bottom-block";
import { PickerScreen } from "./picker-screen";
import { useSettingLabels } from "./setting-labels";
import { useCurrentModelSettings } from "./use-current-model-settings";
import { useModelSelector } from "./use-model-selector";
import { usePickerFocus } from "./use-picker-focus";
import { usePickerLists } from "./use-picker-lists";
import {
  type PickerShortcut,
  usePickerShortcut,
} from "./use-picker-shortcut";

type PickerPanelProps = {
  isPhone: boolean;
  /** «home» on a click, «all» on Cmd/Ctrl+K. */
  initialView: PickerView;
  onSelectModel: (modelId: string) => void;
  onClose: () => void;
  /** Where the panel takes Cmd/Ctrl+K while it is open. */
  shortcutRef: MutableRefObject<PickerShortcut | null>;
};

/**
 * The picker's content. Mounted once per opening, so every opening starts on the
 * current model's tab with the default sort and an empty search.
 */
export const PickerPanel = forwardRef<HTMLInputElement, PickerPanelProps>(
  function PickerPanel(
    { isPhone, initialView, onSelectModel, onClose, shortcutRef },
    searchRef
  ) {
    const t = useTranslations("modelList.picker");
    const tModels = useTranslations("modelList");
    const labels = useSettingLabels();
    const { currentModelId, availableModels } = useModel();
    // The short list and the settings are those of the model the menu opened
    // on, so a pick does not redraw the menu while it closes.
    const [openingModelId] = useState(currentModelId);
    const [hasPicked, setHasPicked] = useState(false);
    const liveSettings = useCurrentModelSettings();
    const settingsRef = useRef(liveSettings);
    if (!hasPicked) {
      settingsRef.current = liveSettings;
    }
    const state = useModelSelector(getModelKind(openingModelId), initialView);
    const { tab, sort, view, direction, query, goTo } = state;
    const shouldFocusSearchRef = useRef(false);
    usePickerShortcut({
      shortcutRef,
      view,
      openAll: () => {
        shouldFocusSearchRef.current = true;
        goTo("all");
      },
    });
    const isSettling = useViewSettling(view);
    const rootRef = usePickerFocus({
      shouldFocusSearchRef,
      view,
      previousView: state.previousView,
      direction,
      isPhone,
    });
    const lists = usePickerLists({
      models: availableModels,
      tab,
      sort,
      query,
      selectedId: currentModelId,
      homeSelectedId: openingModelId,
      getName: (model) => tModels(model.name),
    });

    const isSearching = query.trim() !== "";
    const isList = view === "all" || view === "old";
    const parentView = getParentView(view);
    const goBack = (): void => {
      if (parentView) {
        goTo(parentView);
      }
    };

    const getTitle = (): string => {
      if (isSearching || view === "all") {
        return t("home.allModels");
      }
      if (view === "home") {
        return t("sheetTitle");
      }
      return view === "old" ? t("old.title") : labels.getTitle(view);
    };
    const searchCount = lists.search.current.length + lists.search.old.length;
    let statusText = "";
    if (isSearching) {
      statusText =
        searchCount === 0
          ? t("search.emptyTitle")
          : t("search.status", { count: searchCount });
    }

    return (
      <AnimatedHeight
        className={cn("flex flex-col", getHeightClassName(isPhone, isList))}
        isAnimated={!isSearching}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: only swallows the repeat of a double click */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: keys cannot double click */}
        <div
          className={cn(
            "flex min-h-0 flex-auto flex-col",
            isSettling && "pointer-events-none"
          )}
          onClickCapture={ignoreRepeatedClick}
          ref={rootRef}
        >
          <p className="sr-only" role="status">
            {statusText}
          </p>
          {isPhone ? (
            <SheetHeader
              backTarget={parentView ? view : undefined}
              buttonLabel={
                parentView
                  ? t("backFrom", { title: getTitle() })
                  : t("close")
              }
              isDeeper={parentView !== null}
              onButtonClick={parentView ? goBack : onClose}
              title={getTitle()}
            />
          ) : null}
          <div className="relative flex min-h-0 flex-auto flex-col">
            <AnimatePresence
              custom={direction}
              initial={false}
              mode="popLayout"
            >
              <ViewFrame
                className={isList ? "flex-1" : undefined}
                direction={direction}
                key={view}
                view={view}
              >
                <PickerScreen
                  isPhone={isPhone}
                  lists={lists}
                  onBack={goBack}
                  onSelectModel={(modelId) => {
                    setHasPicked(true);
                    onSelectModel(modelId);
                  }}
                  openingModelId={openingModelId}
                  searchRef={searchRef}
                  settings={settingsRef.current}
                  state={state}
                />
              </ViewFrame>
            </AnimatePresence>
          </div>
          {isPhone && isList ? (
            <PhoneBottomBlock
              oldEntry={
                view === "all" && !isSearching ? lists.oldEntry : null
              }
              onOpenOld={() => goTo("old")}
              onQueryChange={state.setQuery}
              query={query}
              ref={searchRef}
            />
          ) : null}
        </div>
      </AnimatedHeight>
    );
  }
);
