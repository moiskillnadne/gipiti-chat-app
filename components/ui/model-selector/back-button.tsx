"use client";

import { ChevronLeft } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";

type BackButtonProps = {
  /** The screen the button leaves. */
  backTarget: string;
  onClick: () => void;
};

/** Desktop: the back arrow of a deeper screen. */
export function BackButton({ backTarget, onClick }: BackButtonProps) {
  const t = useTranslations("modelList.picker");

  return (
    <button
      aria-label={t("back")}
      className="flex size-8 flex-none items-center justify-center rounded-lg text-ink-2 transition-[background-color] duration-150 ease-out hover:bg-paper-2 hover:text-ink focus-visible:outline-offset-[-2px]"
      data-picker-back={backTarget}
      onClick={onClick}
      type="button"
    >
      <ChevronLeft aria-hidden="true" size={16} />
    </button>
  );
}
