"use client";

import { useTranslations } from "@/lib/i18n/translate";

import type { AnswerState } from "./get-line-state";

type WindowFooterProps = {
  answerState: NonNullable<AnswerState>;
  onShow: () => void;
};

/** Says, to who watched the steps, that the answer has begun or is over. */
export function WindowFooter({ answerState, onShow }: WindowFooterProps) {
  const t = useTranslations("chat.answerSteps");

  return (
    <div className="flex min-h-12 flex-none items-center justify-between gap-3 border-rule border-t px-4 text-ink-2 text-sm">
      {answerState === "writing" ? (
        <span key="writing">{t("window.writingAnswer")}</span>
      ) : (
        <span key="ready">{t("window.answerReady")}</span>
      )}
      {answerState === "ready" && (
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
