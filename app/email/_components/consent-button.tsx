import type { ReactElement } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { getLinkButtonClass } from "./link-button-class";

/** The one button that gives a consent, with its saving and failed states. */
export function ConsentButton({
  label,
  variant,
  isSaving,
  hasFailed,
  onClick,
}: {
  label: string;
  variant: "ink" | "white";
  isSaving: boolean;
  hasFailed: boolean;
  onClick: () => void;
}): ReactElement {
  const t = useTranslations("emailPreferences.page");

  return (
    <>
      <button
        aria-disabled={isSaving}
        className={getLinkButtonClass(variant)}
        onClick={isSaving ? undefined : onClick}
        type="button"
      >
        {isSaving ? t("saving") : label}
      </button>
      {hasFailed && (
        <p className="mt-2 text-danger-ink text-sm" role="alert">
          {t("saveFailed")}
        </p>
      )}
    </>
  );
}
