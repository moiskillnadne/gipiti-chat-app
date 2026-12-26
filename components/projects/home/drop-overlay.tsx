"use client";

import { useTranslations } from "@/lib/i18n/translate";

const SHEET_CLASS =
  "flex h-24 w-[76px] items-end rounded-[12px] border border-rule bg-card p-3 font-mono text-ink text-xs shadow-sm";

/** Over the whole page while files are dragged above it. */
export function DropOverlay() {
  const t = useTranslations("projects.home");

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-3 z-[60] flex flex-col items-center justify-center gap-3 rounded-[24px] border-2 border-citrus-deep border-dashed bg-citrus-soft/95 p-4 text-center"
    >
      <div className="flex gap-2 pb-4">
        <span className={`${SHEET_CLASS} -rotate-6`}>PDF</span>
        <span className={`${SHEET_CLASS} rotate-6`}>DOCX</span>
      </div>
      <p className="font-light text-2xl text-ink">{t("dropTitle")}</p>
      <p className="text-ink-2 text-sm">{t("dropHint")}</p>
    </div>
  );
}
