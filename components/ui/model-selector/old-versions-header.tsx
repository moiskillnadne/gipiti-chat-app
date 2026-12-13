"use client";

import { forwardRef } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { CloseButton } from "./close-button";
import { useSheetDragStart } from "./sheet-drag-context";

type OldVersionsHeaderProps = {
  isPhone: boolean;
  onBack: () => void;
  onClose: () => void;
};

/** Back button, title and caption of the old-versions view (the phone keeps the close ×). */
export const OldVersionsHeader = forwardRef<
  HTMLButtonElement,
  OldVersionsHeaderProps
>(function OldVersionsHeader({ isPhone, onBack, onClose }, ref) {
  const t = useTranslations("modelList.picker");
  const startSheetDrag = useSheetDragStart();

  return (
    <div className="flex-none">
      <div
        className={cn(
          "flex items-center",
          isPhone
            ? "touch-none gap-0 pt-1 pr-2 pl-1"
            : "h-12 gap-1 border-rule border-b px-2"
        )}
        onPointerDown={isPhone ? (startSheetDrag ?? undefined) : undefined}
      >
        <button
          aria-label={t("old.back")}
          className={cn(
            "flex items-center justify-center text-ink-2 focus-visible:outline-offset-[-2px] transition-[background-color] duration-150 ease-out [-webkit-tap-highlight-color:transparent] hover:bg-paper-2 hover:text-ink",
            isPhone ? "size-11 rounded-xl" : "size-8 rounded-lg"
          )}
          onClick={onBack}
          ref={ref}
          type="button"
        >
          <svg
            aria-hidden="true"
            fill="none"
            height={isPhone ? 20 : 16}
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            viewBox="0 0 24 24"
            width={isPhone ? 20 : 16}
          >
            <path d="m15 6-6 6 6 6" />
          </svg>
        </button>
        <h2
          className={cn(
            "flex-1 font-medium",
            isPhone ? "font-semibold text-[18px]" : "text-[14px]"
          )}
        >
          {t("old.title")}
        </h2>
        {isPhone ? <CloseButton onClick={onClose} /> : null}
      </div>
      <p
        className={cn(
          "text-ink-3 leading-[1.45]",
          isPhone ? "px-5 text-[14px]" : "px-5 pt-2.5 text-[12.5px]"
        )}
      >
        {t(isPhone ? "old.captionPhone" : "old.captionDesktop")}
      </p>
    </div>
  );
});
