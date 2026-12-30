"use client";

import { useEffect, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import {
  getAnnouncement,
  NO_ANNOUNCEMENT,
  type TurnState,
} from "./get-announcement";
import { useDelayedReady } from "./use-line-timing";

/** The one thing a screen reader hears of the line. Keep it out of the log. */
export function AnswerStatus({ status, isReconnecting, isBroken }: TurnState) {
  const t = useTranslations("chat.answerSteps");
  const [announcement, setAnnouncement] = useState(NO_ANNOUNCEMENT);
  useEffect(() => {
    setAnnouncement((previous) =>
      getAnnouncement(previous, { status, isReconnecting, isBroken })
    );
  }, [status, isReconnecting, isBroken]);

  const spokenKey = useDelayedReady(announcement.key, "a11y.ready");

  return (
    <output className="sr-only" data-testid="answer-status">
      {spokenKey && <span key={spokenKey}>{t(spokenKey)}</span>}
    </output>
  );
}
