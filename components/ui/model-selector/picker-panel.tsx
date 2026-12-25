"use client";

import { AnimatePresence } from "framer-motion";
import { forwardRef } from "react";

import { AnimatedHeight } from "@/components/ui/animated-height";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { useModel } from "@/contexts/model-context";
import { useTranslations } from "@/lib/i18n/translate";
import { getModelKind } from "@/lib/model-picker/picker-rows";
import {
  getParentView,
  type PickerView,
} from "@/lib/model-picker/picker-view";
import { cn } from "@/lib/utils";

import { BackButton } from "./back-button";
import { PhoneBottomBlock } from "./phone-bottom-block";
import { PickerScreen } from "./picker-screen";
import { SearchInput } from "./search-input";
import { useSettingLabels } from "./setting-labels";
import { useModelSelector } from "./use-model-selector";
import { usePickerFocus } from "./use-picker-focus";
import { usePickerLists } from "./use-picker-lists";
import { ViewFrame } from "./view-frame";

type PickerPanelProps = {
  isPhone: boolean;
  /** «home» on a click, «all» on Cmd/Ctrl+K. */
  initialView: PickerView;
  onSelectModel: (modelId: string) => void;
  onClose: () => void;
};

/**
 * The picker's content. Mounted once per opening, so every opening starts on the
 * current model's tab with the default sort and an empty search.
 */
export const PickerPanel = forwardRef<HTMLInputElement, PickerPanelProps>(
  function PickerPanel(
    { isPhone, initialView, onSelectModel, onClose },
    searchRef
  ) {
    const t = useTranslations("modelList.picker");
    const tModels = useTranslations("modelList");
    const labels = useSettingLabels();
    const { currentModelId, availableModels } = useModel();
    const state = useModelSelector(getModelKind(currentModelId), initialView);
    const { tab, sort, view, direction, query, goTo } = state;
    const rootRef = usePickerFocus({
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

    // The full list takes the whole container; other screens are as tall as they are.
    let heightClassName = isPhone
      ? "max-h-(--sheet-max-height)"
      : "max-h-[calc(100dvh-120px)]";
    if (isList) {
      heightClassName = isPhone
        ? "h-(--sheet-max-height)"
        : "h-[min(600px,calc(100dvh-120px))]";
    }

    return (
      <AnimatedHeight
        className={cn("flex flex-col", heightClassName)}
        isAnimated={!isSearching}
      >
        <div className="flex min-h-0 flex-auto flex-col" ref={rootRef}>
          <p className="sr-only" role="status">
            {statusText}
          </p>
          {isPhone ? (
            <SheetHeader
              backTarget={parentView ? view : undefined}
              buttonLabel={t(parentView ? "back" : "close")}
              isDeeper={parentView !== null}
              onButtonClick={parentView ? goBack : onClose}
              title={getTitle()}
            />
          ) : null}
          {!isPhone && view === "all" ? (
            <SearchInput
              isPhone={false}
              leading={<BackButton backTarget="all" onClick={goBack} />}
              onChange={state.setQuery}
              ref={searchRef}
              value={query}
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
                  onSelectModel={onSelectModel}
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
