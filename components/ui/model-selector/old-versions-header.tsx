"use client";

import { useTranslations } from "@/lib/i18n/translate";

import { BackButton } from "./back-button";

type OldVersionsHeaderProps = {
  onBack: () => void;
};

/** Desktop: back button, title and caption of the old-versions view. */
export function OldVersionsHeader({ onBack }: OldVersionsHeaderProps) {
  const t = useTranslations("modelList.picker");

  return (
    <div className="flex-none">
      <div className="flex h-12 items-center gap-1 border-rule border-b px-2">
        <BackButton backTarget="old" onClick={onBack} />
        <h2 className="flex-1 font-medium text-[14px]">{t("old.title")}</h2>
      </div>
      <p className="px-5 pt-2.5 text-[12.5px] text-ink-3 leading-[1.45]">
        {t("old.captionDesktop")}
      </p>
    </div>
  );
}
