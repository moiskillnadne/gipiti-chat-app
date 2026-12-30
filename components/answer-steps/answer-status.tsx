"use client";

import { useEffect, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import {
  getAnnouncement,
  NO_ANNOUNCEMENT,
  type TurnState,
} from "./get-announcement";

/**
 * The mark of a stopped answer is throttled with the messages and may come just
 * after the status: «Ответ готов» waits this long for it.
 */
const READY_DELAY_MS = 300;

/** The one thing a screen reader hears of the line. Keep it out of the log. */
export function AnswerStatus({ status, isReconnecting, isBroken }: TurnState) {
  const t = useTranslations("chat.answerSteps");
  const [announcement, setAnnouncement] = useState(NO_ANNOUNCEMENT);
  const [spokenKey, setSpokenKey] = useState(NO_ANNOUNCEMENT.key);

  useEffect(() => {
    setAnnouncement((previous) =>
      getAnnouncement(previous, { status, isReconnecting, isBroken })
    );
  }, [status, isReconnecting, isBroken]);

  useEffect(() => {
    if (announcement.key !== "a11y.ready") {
      setSpokenKey(announcement.key);
      return;
    }
    const timer = setTimeout(
      () => setSpokenKey(announcement.key),
      READY_DELAY_MS
    );
    return () => clearTimeout(timer);
  }, [announcement.key]);

  return (
    <output className="sr-only" data-testid="answer-status">
      {spokenKey && <span key={spokenKey}>{t(spokenKey)}</span>}
    </output>
  );
}
