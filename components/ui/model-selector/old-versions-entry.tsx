"use client";

import { AnimatePresence, motion } from "framer-motion";
import { forwardRef } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { OldVersionsEntry } from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

type OldVersionsEntryButtonProps = {
  entry: OldVersionsEntry;
  isPhone: boolean;
  onOpen: () => void;
};

/** Full-width row under the list: how many old models there are, or which one is chosen. */
export const OldVersionsEntryButton = forwardRef<
  HTMLButtonElement,
  OldVersionsEntryButtonProps
>(function OldVersionsEntryButton({ entry, isPhone, onOpen }, ref) {
  const t = useTranslations("modelList");
  const label = entry.selectedOldModel
    ? t("picker.oldEntry.selected", { name: t(entry.selectedOldModel.name) })
    : t("picker.oldEntry.count", { count: entry.count });

  return (
    <button
      className={cn(
        "flex w-full flex-none items-center gap-2 border-rule border-t text-left focus-visible:outline-offset-[-2px] transition-[background-color] duration-150 ease-out [-webkit-tap-highlight-color:transparent] hover:bg-paper-2",
        isPhone ? "h-12 rounded-xl border-t-0 pr-2 pl-1" : "h-11 pr-4 pl-5"
      )}
      onClick={onOpen}
      ref={ref}
      type="button"
    >
      <span
        className={cn(
          "flex-1 font-medium text-ink-2",
          isPhone ? "text-[15px]" : "text-[13px]"
        )}
      >
        {t("picker.oldEntry.title")}
      </span>
      <span
        className={cn(
          "grid justify-items-end text-ink-3",
          isPhone ? "text-[14px]" : "text-[12.5px]"
        )}
      >
        <AnimatePresence initial={false}>
          <motion.span
            animate={{ opacity: 1, y: 0, transition: { duration: 0.2 } }}
            className="[grid-area:1/1]"
            exit={{ opacity: 0, y: -4, transition: { duration: 0.15 } }}
            initial={{ opacity: 0, y: 4 }}
            key={label}
          >
            {label}
          </motion.span>
        </AnimatePresence>
      </span>
      <svg
        aria-hidden="true"
        className="shrink-0 text-ink-3"
        fill="none"
        height={isPhone ? 18 : 14}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        viewBox="0 0 24 24"
        width={isPhone ? 18 : 14}
      >
        <path d="m9 6 6 6-6 6" />
      </svg>
    </button>
  );
});
