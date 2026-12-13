"use client";

import { useTranslations } from "@/lib/i18n/translate";
import { lowerFirst } from "@/lib/model-picker/format-row";
import {
  getActiveCaret,
  nextSortForHeader,
  type PickerSort,
  type SortColumn,
} from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

const CARET_OFF = "#d3d2cc";

type SortHeaderProps = {
  sort: PickerSort;
  isPhone: boolean;
  onSortByColumn: (column: SortColumn) => void;
  onReset: () => void;
};

type ColumnButtonProps = SortHeaderProps & { column: SortColumn };

function caretFill(isActive: boolean, isColumnActive: boolean): string {
  if (isActive) {
    return "var(--ink)";
  }
  return isColumnActive ? CARET_OFF : "var(--ink-4)";
}

function ColumnButton({
  column,
  sort,
  isPhone,
  onSortByColumn,
}: ColumnButtonProps) {
  const t = useTranslations("modelList.picker.sort");
  const activeCaret = getActiveCaret(column, sort);
  const isColumnActive = activeCaret !== null;
  const columnLabel = t(column);
  const nextCaption = t(`caption.${nextSortForHeader(column, sort)}`);

  return (
    <button
      aria-label={
        isColumnActive
          ? t("activeLabel", {
              column: columnLabel,
              order: lowerFirst(t(`caption.${sort}`)),
            })
          : t("inactiveLabel", { column: columnLabel })
      }
      className={cn(
        "flex w-max items-center justify-self-center gap-1 whitespace-nowrap rounded-md px-1 focus-visible:outline-offset-[-2px] transition-colors duration-150 ease-out [-webkit-tap-highlight-color:transparent] hover:text-ink",
        isPhone ? "h-11 text-[13px]" : "h-[34px] text-[11.5px]",
        isColumnActive ? "font-medium text-ink" : "text-ink-3"
      )}
      onClick={() => onSortByColumn(column)}
      title={nextCaption}
      type="button"
    >
      {columnLabel}
      <svg
        aria-hidden="true"
        className="shrink-0"
        height={isPhone ? 12 : 11}
        viewBox="0 0 8 12"
        width={isPhone ? 8 : 7}
      >
        <path
          className="transition-[fill] duration-150 ease-out"
          d="M4 .8 7.4 4.6H.6Z"
          fill={caretFill(activeCaret === "up", isColumnActive)}
        />
        <path
          className="transition-[fill] duration-150 ease-out"
          d="M4 11.2.6 7.4h6.8Z"
          fill={caretFill(activeCaret === "down", isColumnActive)}
        />
      </svg>
    </button>
  );
}

/** Order caption on the left, "Скорость" and "Цена" over the meter columns. */
export function SortHeader(props: SortHeaderProps) {
  const { sort, isPhone, onReset } = props;
  const t = useTranslations("modelList.picker.sort");

  return (
    <div
      className={cn(
        "grid flex-none items-center",
        isPhone
          ? "mt-2 h-11 grid-cols-[24px_minmax(0,1fr)_58px_58px_18px] gap-x-3 px-5"
          : "mt-1 h-[34px] grid-cols-[20px_minmax(0,1fr)_52px_52px_14px] gap-x-2.5 px-5"
      )}
    >
      <span />
      <span
        className={cn(
          "flex min-w-0 items-center gap-0.5 text-ink-3",
          isPhone ? "text-[13px]" : "text-[11.5px]"
        )}
      >
        <span className="truncate">{t(`caption.${sort}`)}</span>
        {sort === "popular" ? null : (
          <button
            aria-label={t("reset")}
            className={cn(
              "flex flex-none items-center justify-center rounded-md focus-visible:outline-offset-[-2px] transition-colors duration-150 ease-out [-webkit-tap-highlight-color:transparent] hover:bg-paper-2 hover:text-ink",
              isPhone ? "h-11 w-7" : "size-[22px]"
            )}
            onClick={onReset}
            title={t("reset")}
            type="button"
          >
            <svg
              aria-hidden="true"
              fill="none"
              height={isPhone ? 13 : 11}
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="2.2"
              viewBox="0 0 24 24"
              width={isPhone ? 13 : 11}
            >
              <path d="M7 7l10 10M17 7 7 17" />
            </svg>
          </button>
        )}
      </span>
      <ColumnButton {...props} column="speed" />
      <ColumnButton {...props} column="price" />
      <span />
    </div>
  );
}
