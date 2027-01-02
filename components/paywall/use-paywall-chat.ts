"use client";

import { useEffect, useRef } from "react";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";
import { usePaywallActions } from "./paywall-context";
import { isAnswerCutByBalance } from "./paywall-rules";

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
  const latestRef = useRef({ messages, initialMessages, retry, t });
  latestRef.current = { messages, initialMessages, retry, t };
  const wasAnsweringRef = useRef(false);

  useEffect(
    () => actions?.registerChat(chatId, () => latestRef.current.retry()),
    [actions, chatId]
  );

  useEffect(() => {
    const wasAnswering = wasAnsweringRef.current;
    wasAnsweringRef.current = isAnswering;
    if (!(actions && wasAnswering) || isAnswering) {
      return;
    }
    const timer = setTimeout(() => {
      const latest = latestRef.current;
      const answer = latest.messages.at(-1);
      const isStored = latest.initialMessages.some(
        (message) => message.id === answer?.id
      );
      if (answer?.role !== "assistant" || isStored) {
        return;
      }
      actions.reportAnswerEnd({
        chatId,
        isCut: isAnswerCutByBalance(answer, [
          latest.t("errors.answerCutByBalanceAssistant"),
          latest.t("errors.answerCutByBalanceEmailBonusAssistant", {
            amount: formatEmailBonusAmount(),
          }),
        ]),
      });
    }, LAST_PARTS_DELAY_MS);

    return () => clearTimeout(timer);
  }, [actions, chatId, isAnswering]);
};
