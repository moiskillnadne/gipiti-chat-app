"use client";

import { useTranslations } from "@/lib/i18n/translate";
import type { PickerModelRow } from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

import { ModelRow } from "./model-row";

type HomeListProps = {
  rows: readonly PickerModelRow[];
  selectedId: string;
  isPhone: boolean;
  /** Only text models have speed and price columns, and so this header. */
  hasColumns: boolean;
  onSelect: (modelId: string) => void;
};

/** The few popular models of the first screen: no sorting, no scrolling of its own. */
export function HomeList({
  rows,
  selectedId,
  isPhone,
  hasColumns,
  onSelect,
}: HomeListProps) {
  const t = useTranslations("modelList.picker");

  return (
    <>
      {hasColumns ? (
        <div
          className={cn(
            "grid h-8 items-center text-ink-3",
            isPhone
              ? "grid-cols-[24px_minmax(0,1fr)_58px_58px_18px] gap-x-3 px-3 text-[13px]"
              : "grid-cols-[20px_minmax(0,1fr)_52px_52px_14px] gap-x-2.5 px-3.5 text-[11.5px]"
          )}
        >
          <span className="col-span-2">{t("home.popular")}</span>
          <span className="justify-self-center">{t("sort.speed")}</span>
          <span className="justify-self-center">{t("sort.price")}</span>
        </div>
      ) : null}
      <div aria-label={t("listLabel")} role="listbox">
        {rows.map((row) => (
          <ModelRow
            isLayoutAnimated={false}
            isPhone={isPhone}
            isSelected={row.model.id === selectedId}
            key={row.model.id}
            onSelect={() => onSelect(row.model.id)}
            query=""
            row={row}
          />
        ))}
      </div>
    </>
  );
}
