"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { formatAnswerSeconds, splitMatch } from "@/lib/model-picker/format-row";
import type { PickerModelRow } from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

import { PriceMeter, SpeedMeter } from "./model-meters";
import { ProviderLogoTile } from "./provider-logo-tile";

const ROW_LAYOUT_TRANSITION = {
  type: "spring",
  duration: 0.3,
  bounce: 0,
} as const;

const GRID_COLUMNS = {
  phoneMeters: "grid-cols-[24px_minmax(0,1fr)_58px_58px_18px]",
  phonePlain: "grid-cols-[24px_minmax(0,1fr)_18px]",
  desktopMeters: "grid-cols-[20px_minmax(0,1fr)_52px_52px_14px]",
  desktopPlain: "grid-cols-[20px_minmax(0,1fr)_14px]",
} as const;

type ModelRowProps = {
  row: PickerModelRow;
  isSelected: boolean;
  isPhone: boolean;
  /** Layout animation of sorting; off while searching and across tab switches. */
  isLayoutAnimated: boolean;
  query: string;
  onSelect: () => void;
};

function getGridColumns(isPhone: boolean, hasMeters: boolean): string {
  if (isPhone) {
    return hasMeters ? GRID_COLUMNS.phoneMeters : GRID_COLUMNS.phonePlain;
  }
  return hasMeters ? GRID_COLUMNS.desktopMeters : GRID_COLUMNS.desktopPlain;
}

/** The matched part of a name is bold ink; the rest keeps the name's colour. */
function renderName(name: string, query: string): ReactNode {
  const parts = splitMatch(name, query);
  if (parts === null) {
    return name;
  }
  return (
    <>
      {parts.before}
      <b className="font-semibold text-ink">{parts.match}</b>
      {parts.after}
    </>
  );
}

export function ModelRow({
  row,
  isSelected,
  isPhone,
  isLayoutAnimated,
  query,
  onSelect,
}: ModelRowProps) {
  const t = useTranslations("modelList");
  const tRow = useTranslations("modelList.picker.row");
  const { model, speedLevel, priceLevel, successor } = row;
  const name = t(model.name);
  const hasMeters = speedLevel !== null && priceLevel !== null;
  const isSearching = query.trim() !== "";
  const hint =
    row.isOld && successor
      ? t("picker.old.hint", { name: t(successor.name) })
      : null;
  const isNameMuted = !isSelected && isSearching;
  const iconSize = isPhone ? 15 : 13;

  const labelParts = [name];
  if (row.isOld) {
    labelParts.push(tRow("oldVersion"));
  }
  if (hasMeters) {
    labelParts.push(
      tRow("speedLevel", { level: speedLevel }),
      tRow("priceLevel", { level: priceLevel })
    );
  }

  let speedTitle = "";
  if (row.answerSeconds !== null) {
    const seconds = formatAnswerSeconds(row.answerSeconds);
    speedTitle = tRow("speedTitle", { seconds });
    if (row.isSpeedEstimated) {
      speedTitle += tRow("speedEstimated");
    }
  }

  return (
    <motion.button
      aria-label={labelParts.join(", ")}
      aria-selected={isSelected}
      className={cn(
        "grid w-full items-center text-left focus-visible:outline-offset-[-2px] [-webkit-tap-highlight-color:transparent]",
        "transition-[background-color] duration-150 ease-out",
        isPhone
          ? "h-[52px] gap-x-3 rounded-xl px-3"
          : "h-10 gap-x-2.5 rounded-[10px] px-3.5",
        getGridColumns(isPhone, hasMeters),
        isSelected ? "bg-citrus-soft/55" : "hover:bg-paper-2"
      )}
      data-testid={`model-option-${model.id}`}
      layout={isLayoutAnimated ? "position" : false}
      onClick={onSelect}
      role="option"
      transition={ROW_LAYOUT_TRANSITION}
      type="button"
    >
      <ProviderLogoTile
        isOnTint={isSelected}
        model={model}
        name={name}
        size={isPhone ? 24 : 20}
      />
      <span
        className={cn(
          "flex min-w-0 gap-x-2",
          isPhone ? "flex-col items-start gap-y-px" : "items-center"
        )}
      >
        <span
          className={cn(
            "min-w-0 max-w-full truncate",
            isPhone ? "text-[15px]" : "flex-none text-[13.5px]",
            isSelected && "font-medium",
            isNameMuted ? "text-ink-2" : "text-ink"
          )}
        >
          {isSearching ? renderName(name, query) : name}
        </span>
        {hint ? (
          <span
            className={cn(
              "min-w-0 max-w-full truncate font-normal text-ink-3",
              isPhone ? "text-[12.5px]" : "text-[12px]"
            )}
          >
            {hint}
          </span>
        ) : null}
      </span>
      {hasMeters ? (
        <>
          <SpeedMeter level={speedLevel} size={iconSize} title={speedTitle} />
          <PriceMeter
            level={priceLevel}
            size={iconSize}
            title={tRow(`price.${priceLevel}`)}
          />
        </>
      ) : null}
      <svg
        aria-hidden="true"
        className={cn(
          "text-citrus-ink transition-opacity duration-150 ease-out",
          isSelected ? "opacity-100" : "opacity-0"
        )}
        fill="none"
        height={isPhone ? 18 : 14}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.2"
        viewBox="0 0 24 24"
        width={isPhone ? 18 : 14}
      >
        <path d="M5 12.5 10 17 19 7" />
      </svg>
    </motion.button>
  );
}
