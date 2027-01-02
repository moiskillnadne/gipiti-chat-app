"use client";

import { ChevronLeft, X } from "lucide-react";

import { useSheetDragStart } from "./sheet-drag-context";

type SheetHeaderProps = {
  title: string;
  /** A deeper screen has a back arrow where the first one has the close ×. */
  isDeeper: boolean;
  buttonLabel: string;
  onButtonClick: () => void;
  /** Marks the back button for whoever moves the focus to it. */
  backTarget?: string;
  /** The sheet cannot be left now. */
  isDisabled?: boolean;
  /** A disabled button stays focusable, so that the focus is not dropped. */
  isFocusKept?: boolean;
};

/** Grip, round button and centred title; the whole header drags the sheet. */
export function SheetHeader({
  title,
  isDeeper,
  buttonLabel,
  onButtonClick,
  backTarget,
  isDisabled = false,
  isFocusKept = false,
}: SheetHeaderProps) {
  const startSheetDrag = useSheetDragStart();
  const Icon = isDeeper ? ChevronLeft : X;

  return (
    <div
      className="flex flex-none touch-none flex-col items-center gap-3 px-3.5 pt-2.5 pb-3"
      onPointerDown={startSheetDrag ?? undefined}
    >
      <span aria-hidden="true" className="h-1 w-9 rounded-full bg-rule-strong" />
      <div className="relative flex h-11 w-full items-center justify-center">
        <button
          aria-label={buttonLabel}
          className="absolute top-0 left-0 flex size-11 items-center justify-center rounded-full border border-rule bg-white text-ink [-webkit-tap-highlight-color:transparent] disabled:opacity-40 aria-disabled:opacity-40"
          data-picker-back={backTarget}
          aria-disabled={isFocusKept ? isDisabled : undefined}
          disabled={isDisabled && !isFocusKept}
          onClick={onButtonClick}
          // The button is not a handle: a press on it must not start a drag.
          onPointerDown={(event) => event.stopPropagation()}
          type="button"
        >
          <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
        </button>
        <h2 className="px-14 text-center font-semibold text-[17px] text-ink">
          {title}
        </h2>
      </div>
    </div>
  );
}
