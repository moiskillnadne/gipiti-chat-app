"use client";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

type LockedHintProps = {
  /** Text only, without the strip under a list. */
  isPlain?: boolean;
};

/** Shown when the chat has its own model: another pick opens a new chat. */
export function LockedHint({ isPlain = false }: LockedHintProps) {
  const t = useTranslations("modelList.footer");

  return (
    <div
      className={cn(
        "flex-none px-3.5 text-[12px] text-ink-3",
        isPlain ? "py-1" : "border-rule border-t bg-card-sunk py-2"
      )}
      data-testid="model-locked-hint"
      role="note"
    >
      {t("lockedHint")}
    </div>
  );
}
