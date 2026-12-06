"use client";

import { useTranslations } from "@/lib/i18n/translate";

/** Shown when the chat has its own model: another pick opens a new chat. */
export function LockedHint() {
  const t = useTranslations("modelList.footer");

  return (
    <div
      className="border-rule border-t bg-card-sunk px-3.5 py-2 text-[12px] text-ink-3"
      data-testid="model-locked-hint"
      role="note"
    >
      {t("lockedHint")}
    </div>
  );
}
