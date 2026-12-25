"use client";

import { X } from "lucide-react";

import { useModel } from "@/contexts/model-context";
import {
  isImageGenerationModel,
  isVideoGenerationModel,
} from "@/lib/ai/models";
import { useTranslations } from "@/lib/i18n/translate";

import { useEarlierChatsNotice } from "./hooks/use-earlier-chats-notice";
import { shouldShowEarlierChatsNotice } from "./model/notice";

const NOTICE_CLASS =
  "rounded-[14px] border border-rule bg-paper-2 px-4 py-3 text-ink-2 text-sm";
const ACTION_CLASS =
  "min-h-11 font-medium text-ink underline decoration-rule-strong underline-offset-4";

/** The chosen model reads neither instructions nor files. */
export function MediaModelNotice() {
  const t = useTranslations("projects.home");
  const { currentModelId } = useModel();
  const isMediaModel =
    isImageGenerationModel(currentModelId) ||
    isVideoGenerationModel(currentModelId);

  return isMediaModel ? (
    <p className="px-1 pb-1.5 text-[13px] text-ink-3">{t("mediaNotice")}</p>
  ) : null;
}

export function ArchivedNotice({ onRestore }: { onRestore: () => void }) {
  const t = useTranslations("projects.home");

  return (
    <div className={`flex flex-wrap items-center gap-x-4 ${NOTICE_CLASS}`}>
      <p>{t("archivedNotice")}</p>
      <button className={ACTION_CLASS} onClick={onRestore} type="button">
        {t("restore")}
      </button>
    </div>
  );
}

type EarlierChatsNoticeProps = {
  projectId: string;
  usageCount: number;
  isArchived: boolean;
  chatCount: number | undefined;
  onAddChats: (returnFocusTo: HTMLElement) => void;
};

/** Said once to a project used before chats were kept in it. */
export function EarlierChatsNotice({
  projectId,
  usageCount,
  isArchived,
  chatCount,
  onAddChats,
}: EarlierChatsNoticeProps) {
  const t = useTranslations("projects.home");
  const { isDismissed, dismiss } = useEarlierChatsNotice(projectId);
  const isShown = shouldShowEarlierChatsNotice({
    usageCount,
    isArchived,
    chatCount,
    isDismissed,
  });

  return isShown ? (
    <div className={`flex items-start gap-2 ${NOTICE_CLASS}`}>
      <div className="min-w-0 flex-1">
        <p>{t("earlierNotice")}</p>
        <button
          className={ACTION_CLASS}
          onClick={(event) => onAddChats(event.currentTarget)}
          type="button"
        >
          {t("addFromHistory")}
        </button>
      </div>
      <button
        aria-label={t("dismissNotice")}
        className="flex size-11 shrink-0 items-center justify-center rounded-[12px] hover:bg-paper-3"
        onClick={dismiss}
        type="button"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  ) : null;
}
