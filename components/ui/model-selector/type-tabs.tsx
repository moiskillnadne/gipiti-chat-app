"use client";

import { motion } from "framer-motion";
import { useId } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { ModelKind } from "@/lib/model-picker/picker-rows";
import { cn } from "@/lib/utils";

const KINDS: readonly ModelKind[] = ["text", "image", "video"];

type TypeTabsProps = {
  tab: ModelKind;
  onChange: (tab: ModelKind) => void;
  isPhone: boolean;
};

/** Segmented control; the white pill slides between tabs. */
export function TypeTabs({ tab, onChange, isPhone }: TypeTabsProps) {
  const t = useTranslations("modelList.picker");
  // One pill per picker: a second mounted panel must not share its layout.
  const pillLayoutId = `model-picker-type-tab-${useId()}`;

  return (
    <div
      aria-label={t("tabsLabel")}
      className="grid grid-cols-3 rounded-full bg-paper-2 p-[3px]"
      role="tablist"
    >
      {KINDS.map((kind) => {
        const isActive = kind === tab;
        return (
          <button
            aria-selected={isActive}
            className={cn(
              "relative rounded-full font-medium focus-visible:outline-offset-[-2px] transition-colors duration-150 ease-out [-webkit-tap-highlight-color:transparent]",
              isPhone ? "h-[34px] text-[14px]" : "h-7 text-[12.5px]",
              isActive ? "text-ink" : "text-ink-2"
            )}
            key={kind}
            onClick={() => onChange(kind)}
            role="tab"
            type="button"
          >
            {isActive ? (
              <motion.span
                className="absolute inset-0 rounded-full bg-white shadow-[0_1px_2px_rgba(20,22,26,.08)]"
                layoutId={pillLayoutId}
                transition={{ type: "spring", duration: 0.4, bounce: 0 }}
              />
            ) : null}
            <span className="relative">{t(`tabs.${kind}`)}</span>
          </button>
        );
      })}
    </div>
  );
}
