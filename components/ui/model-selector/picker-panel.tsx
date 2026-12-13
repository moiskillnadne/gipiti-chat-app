"use client";

import { AnimatePresence, motion } from "framer-motion";
import { forwardRef, useEffect, useRef } from "react";

import { useModel } from "@/contexts/model-context";
import { useTranslations } from "@/lib/i18n/translate";
import { getModelKind } from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

import { CloseButton } from "./close-button";
import { PhoneBottomBlock } from "./phone-bottom-block";
import { PickerMainView, PickerOldView, PickerSearchView } from "./picker-views";
import { SearchInput } from "./search-input";
import { useSheetDragStart } from "./sheet-drag-context";
import { useModelSelector } from "./use-model-selector";
import { usePickerLists } from "./use-picker-lists";

const EASE_CANON = [0.22, 1, 0.36, 1] as const;

const VIEW_VARIANTS = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 24 }),
  center: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.25, ease: EASE_CANON },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: -direction * 12,
    transition: { duration: 0.15, ease: "easeOut" },
  }),
} as const;

type PickerPanelProps = {
  isPhone: boolean;
  onSelectModel: (modelId: string) => void;
  onClose: () => void;
};

/**
 * The picker's content. Mounted once per opening, so every opening starts on the
 * current model's tab with the default sort and an empty search.
 */
export const PickerPanel = forwardRef<HTMLInputElement, PickerPanelProps>(
  function PickerPanel({ isPhone, onSelectModel, onClose }, searchRef) {
    const t = useTranslations("modelList");
    const { currentModelId, isModelLocked, availableModels } = useModel();
    const state = useModelSelector(getModelKind(currentModelId));
    const { tab, sort, view, query } = state;
    const backRef = useRef<HTMLButtonElement>(null);
    const entryRef = useRef<HTMLButtonElement>(null);
    const previousViewRef = useRef(view);
    const startSheetDrag = useSheetDragStart();

    const lists = usePickerLists({
      models: availableModels,
      tab,
      sort,
      query,
      selectedId: currentModelId,
      getName: (model) => t(model.name),
    });
    const isSearching = query.trim() !== "";
    const direction = view === "old" ? 1 : -1;

    // Entering the old view focuses its back button; leaving it, the entry.
    useEffect(() => {
      if (previousViewRef.current === view) {
        return;
      }
      previousViewRef.current = view;
      (view === "old" ? backRef : entryRef).current?.focus();
    }, [view]);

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

    const searchCount = lists.search.current.length + lists.search.old.length;
    let statusText = "";
    if (isSearching) {
      statusText =
        searchCount === 0
          ? t("picker.search.emptyTitle")
          : t("picker.search.status", { count: searchCount });
    }

    const isDesktopSearchShown = !isPhone && (view === "main" || isSearching);

    return (
      <div className="flex h-full min-h-0 flex-col">
        <p className="sr-only" role="status">
          {statusText}
        </p>
        {isPhone && (view === "main" || isSearching) ? (
          <div
            className="flex flex-none touch-none items-center justify-between pt-1 pr-2 pl-5"
            onPointerDown={startSheetDrag ?? undefined}
          >
            <div
              aria-hidden="true"
              className="font-semibold text-[18px] text-ink"
            >
              {t("picker.sheetTitle")}
            </div>
            <CloseButton onClick={onClose} />
          </div>
        ) : null}
        {isDesktopSearchShown ? (
          <SearchInput
            isPhone={false}
            onChange={state.setQuery}
            ref={searchRef}
            value={query}
          />
        ) : null}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {isSearching ? (
            <PickerSearchView
              {...shared}
              query={query}
              results={lists.search}
            />
          ) : (
            <AnimatePresence custom={direction} initial={false} mode="popLayout">
              <motion.div
                animate="center"
                className={cn("flex min-h-0 flex-1 flex-col")}
                custom={direction}
                exit="exit"
                initial="enter"
                key={view}
                variants={VIEW_VARIANTS}
              >
                {view === "main" ? (
                  <PickerMainView
                    {...shared}
                    entryRef={entryRef}
                    oldEntry={lists.oldEntry}
                    onOpenOld={state.openOldView}
                    onTabChange={state.setTab}
                    rows={lists.mainRows}
                  />
                ) : (
                  <PickerOldView
                    {...shared}
                    backRef={backRef}
                    onBack={state.closeOldView}
                    onClose={onClose}
                    rows={lists.oldRows}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
        {isPhone ? (
          <PhoneBottomBlock
            entryRef={entryRef}
            oldEntry={view === "main" && !isSearching ? lists.oldEntry : null}
            onOpenOld={state.openOldView}
            onQueryChange={state.setQuery}
            query={query}
            ref={searchRef}
          />
        ) : null}
      </div>
    );
  }
);
