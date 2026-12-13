"use client";

import { motion } from "framer-motion";
import { type ReactNode, useLayoutEffect, useRef } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { PickerModelRow } from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

import { centeredScrollTop } from "./centered-scroll-top";
import { ModelRow } from "./model-row";

type ModelListProps = {
  rows: readonly PickerModelRow[];
  /** Search only: old models listed under their own heading. */
  oldRows?: readonly PickerModelRow[];
  /** Phone legend and the like: scrolls with the rows, after the last one. */
  footer?: ReactNode;
  selectedId: string;
  query: string;
  isPhone: boolean;
  onSelect: (modelId: string) => void;
};

/** Centres the selected row in the list, or scrolls to the top when it is not there. */
function scrollToSelected(list: HTMLElement): void {
  const selectedRow = list.querySelector<HTMLElement>('[aria-selected="true"]');
  if (!selectedRow) {
    list.scrollTop = 0;
    return;
  }
  const listRect = list.getBoundingClientRect();
  const rowRect = selectedRow.getBoundingClientRect();
  // The popover opens with a scale transform; undo it to get layout pixels.
  const scale = list.offsetHeight > 0 ? listRect.height / list.offsetHeight : 1;
  list.scrollTop = centeredScrollTop({
    rowOffsetTop: (rowRect.top - listRect.top) / scale + list.scrollTop,
    rowHeight: selectedRow.offsetHeight,
    listHeight: list.clientHeight,
    listScrollHeight: list.scrollHeight,
  });
}

export function ModelList({
  rows,
  oldRows = [],
  footer,
  selectedId,
  query,
  isPhone,
  onSelect,
}: ModelListProps) {
  const t = useTranslations("modelList.picker");
  const listRef = useRef<HTMLDivElement>(null);
  const isSearching = query.trim() !== "";

  // The list mounts per tab and view (and when the selector opens).
  useLayoutEffect(() => {
    if (listRef.current) {
      scrollToSelected(listRef.current);
    }
  }, []);

  if (rows.length === 0 && oldRows.length === 0) {
    return (
      <div className="min-h-0 flex-1 border-rule border-t px-5 py-9 text-center">
        <p className="text-[14px] text-ink-2">{t("search.emptyTitle")}</p>
        <p className="mt-1 text-[13px] text-ink-3">{t("search.emptyHint")}</p>
      </div>
    );
  }

  const renderRow = (row: PickerModelRow) => (
    <ModelRow
      isLayoutAnimated={!isSearching}
      isPhone={isPhone}
      isSelected={row.model.id === selectedId}
      key={row.model.id}
      onSelect={() => onSelect(row.model.id)}
      query={query}
      row={row}
    />
  );

  return (
    <motion.div
      aria-label={t(isSearching ? "searchListLabel" : "listLabel")}
      className={cn(
        "min-h-0 flex-1 overflow-y-auto overscroll-contain border-rule border-t pt-1 pb-2",
        isPhone ? "px-2" : "px-1.5"
      )}
      layoutScroll
      ref={listRef}
      role="listbox"
    >
      {rows.map(renderRow)}
      {oldRows.length > 0 ? (
        <>
          <div
            className={cn(
              "mx-3 mt-1.5 mb-0.5 border-rule border-t pt-3 font-medium text-ink-2",
              isPhone ? "text-[13px]" : "text-[12.5px]"
            )}
            role="presentation"
          >
            {t("search.oldHeading")}
          </div>
          {oldRows.map(renderRow)}
        </>
      ) : null}
      {footer}
    </motion.div>
  );
}
