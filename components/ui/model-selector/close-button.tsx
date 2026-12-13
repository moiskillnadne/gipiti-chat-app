"use client";

import { useTranslations } from "@/lib/i18n/translate";

type CloseButtonProps = {
  onClick: () => void;
};

/** The phone sheet's close ×. */
export function CloseButton({ onClick }: CloseButtonProps) {
  const t = useTranslations("modelList.picker");

  return (
    <button
      aria-label={t("close")}
      className="flex size-11 items-center justify-center text-ink-2 [-webkit-tap-highlight-color:transparent]"
      onClick={onClick}
      type="button"
    >
      <svg
        aria-hidden="true"
        fill="none"
        height="18"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.8"
        viewBox="0 0 24 24"
        width="18"
      >
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </button>
  );
}
