"use client";

import { useEffect, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import {
  type ChatStatus,
  getAnnouncement,
  NO_ANNOUNCEMENT,
} from "./get-announcement";

/** The one thing a screen reader hears of the line. Keep it out of the log. */
export function AnswerStatus({ status }: { status: ChatStatus }) {
  const t = useTranslations("chat.answerSteps");
  const [announcement, setAnnouncement] = useState(NO_ANNOUNCEMENT);

  useEffect(() => {
    setAnnouncement((previous) => getAnnouncement(previous, status));
  }, [status]);

  return (
    <output className="sr-only" data-testid="answer-status">
      {announcement.key && (
        <span key={announcement.key}>{t(announcement.key)}</span>
      )}
    </output>
  );
}
