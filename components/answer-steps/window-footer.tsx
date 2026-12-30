"use client";

import { useTranslations } from "@/lib/i18n/translate";

type WindowFooterProps = {
  isLoading: boolean;
  isWorking: boolean;
  onShow: () => void;
};

/** Says, to who watched the steps, that the answer has begun or is over. */
export function WindowFooter({
  isLoading,
  isWorking,
  onShow,
}: WindowFooterProps) {
  const t = useTranslations("chat.answerSteps");

  if (isWorking) {
    return null;
  }

  return (
    <div className="flex min-h-12 flex-none items-center justify-between gap-3 border-rule border-t px-4 text-ink-2 text-sm">
      {isLoading ? (
        <span key="writing">{t("window.writingAnswer")}</span>
      ) : (
        <span key="ready">{t("window.answerReady")}</span>
      )}
      {!isLoading && (
        <button
          className="min-h-11 flex-none cursor-pointer font-medium text-ink"
          onClick={onShow}
          type="button"
        >
          {t("window.show")}
        </button>
      )}
    </div>
  );
}
