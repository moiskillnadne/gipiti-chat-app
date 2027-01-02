"use client";

import { useEffect, useRef } from "react";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";
import { usePaywallActions } from "./paywall-context";
import { findWaitingQuestionId, isAnswerCutByBalance } from "./paywall-rules";

/** The messages are written at most every 100 ms: read them after that. */
const LAST_PARTS_DELAY_MS = 300;

/**
 * Tells the window what happens in one chat: its answers end, and how to ask
 * its question again. A stored chat that is only opened reports nothing.
 */
export const usePaywallChat = ({
  chatId,
  messages,
  initialMessages,
  isAnswering,
  retry,
}: {
  chatId: string;
  messages: ChatMessage[];
  initialMessages: ChatMessage[];
  isAnswering: boolean;
  retry: () => void;
}): void => {
  const actions = usePaywallActions();
  const t = useTranslations("chat");
  const amount = formatEmailBonusAmount();
  const cutNotices = [
    t("errors.answerCutByBalanceAssistant"),
    t("errors.answerCutByBalanceEmailBonusAssistant", { amount }),
  ];
  const waitingQuestionId =
    actions && !isAnswering
      ? findWaitingQuestionId(messages, [
          ...cutNotices,
          t("errors.quotaExceededAssistant"),
          t("errors.quotaExceededEmailBonusAssistant", { amount }),
        ])
      : null;
  const latestRef = useRef({ messages, initialMessages, retry, cutNotices });
  latestRef.current = { messages, initialMessages, retry, cutNotices };
  const wasAnsweringRef = useRef(false);

  useEffect(
    () => actions?.registerChat(chatId, () => latestRef.current.retry()),
    [actions, chatId]
  );

  useEffect(() => {
    actions?.setWaitingQuestion(waitingQuestionId);
  }, [actions, waitingQuestionId]);

  useEffect(() => {
    const wasAnswering = wasAnsweringRef.current;
    wasAnsweringRef.current = isAnswering;
    if (isAnswering && !wasAnswering) {
      actions?.reportRequestStart();
    }
    if (!(actions && wasAnswering) || isAnswering) {
      return;
    }
    // At once: the balance is already being re-read, and the banner must not
    // show for the moment before the window.
    actions.holdBanner();
    let isReported = false;
    const timer = setTimeout(() => {
      const latest = latestRef.current;
      const answer = latest.messages.at(-1);
      const isStored = latest.initialMessages.some(
        (message) => message.id === answer?.id
      );
      if (answer?.role !== "assistant" || isStored) {
        actions.releaseBanner();
        return;
      }
      isReported = true;
      const questionId = latest.messages.findLast(
        (message) => message.role === "user"
      )?.id;
      actions.reportAnswerEnd({
        question: questionId ? { chatId, questionId } : null,
        isCut: isAnswerCutByBalance(answer, latest.cutNotices),
      });
    }, LAST_PARTS_DELAY_MS);

    return () => {
      clearTimeout(timer);
      if (!isReported) {
        actions.releaseBanner();
      }
    };
  }, [actions, chatId, isAnswering]);
};
