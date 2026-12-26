"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { type RefObject, useCallback } from "react";

import { splitTurnTail } from "@/components/chat-reconnect-messages";
import type { OutgoingMessage } from "@/components/chat-send-recovery";
import type { UseChatReconnectResult } from "@/components/use-chat-reconnect";
import { useDelayedBalanceReread } from "@/hooks/use-delayed-balance-reread";
import type { ChatMessage } from "@/lib/types";

type Reconnect = Pick<
  UseChatReconnectResult,
  "cancelAndSettle" | "noteRemovedAnswers" | "stopReconnect"
>;

type SettledActionsParams = {
  reconnect: Reconnect;
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  messages: ChatMessage[];
  handleStop: () => void;
  hasTurnId: () => boolean;
};

/**
 * A new request must not start while a reconnect still has one in flight:
 * `stop()` would hit the new one. Every way to start a request (the composer,
 * the message editor, the retry) goes through these.
 */
export const useSettledActions = ({
  reconnect,
  regenerate,
  messages,
  handleStop,
  hasTurnId,
}: SettledActionsParams): {
  regenerateSettled: UseChatHelpers<ChatMessage>["regenerate"];
  handleStopTurn: () => void;
} => {
  const { cancelAndSettle, noteRemovedAnswers, stopReconnect } = reconnect;

  const rereadBalanceLater = useDelayedBalanceReread();

  const regenerateSettled = useCallback<
    UseChatHelpers<ChatMessage>["regenerate"]
  >(
    async (options) => {
      await cancelAndSettle();
      // The old answer stays stored until the new turn starts: if this request
      // gets no response, a `finished` of only these answers is not the new one.
      noteRemovedAnswers(
        splitTurnTail(messages).tail.map((answer) => answer.id)
      );
      return regenerate(options);
    },
    [cancelAndSettle, noteRemovedAnswers, messages, regenerate]
  );

  const handleStopTurn = useCallback(() => {
    // Without a turn id (a page opened on an unanswered message, no replay yet)
    // Stop cannot tell the server which turn to end: it keeps running. The
    // loop then ends with the "connection lost" row instead of silence.
    stopReconnect(hasTurnId());
    handleStop();
    rereadBalanceLater();
  }, [stopReconnect, hasTurnId, handleStop, rereadBalanceLater]);

  return { regenerateSettled, handleStopTurn };
};

type SettledSendParams = {
  reconnect: Reconnect;
  sendMessage: UseChatHelpers<ChatMessage>["sendMessage"];
  trackSubmission: (
    message: OutgoingMessage,
    wasChatEmpty: boolean
  ) => OutgoingMessage;
  messageCountRef: RefObject<number>;
  /** Called with each new user message right before it is sent. */
  onMessageSend?: (message: OutgoingMessage, wasChatEmpty: boolean) => void;
};

export const useSettledSend = ({
  reconnect,
  sendMessage,
  trackSubmission,
  messageCountRef,
  onMessageSend,
}: SettledSendParams): ((message: OutgoingMessage) => Promise<void>) => {
  const { cancelAndSettle, noteRemovedAnswers } = reconnect;

  return useCallback(
    async (message: OutgoingMessage) => {
      await cancelAndSettle();
      noteRemovedAnswers([]);
      const wasChatEmpty = messageCountRef.current === 0;
      onMessageSend?.(message, wasChatEmpty);
      return sendMessage(trackSubmission(message, wasChatEmpty));
    },
    [
      cancelAndSettle,
      noteRemovedAnswers,
      sendMessage,
      trackSubmission,
      messageCountRef,
      onMessageSend,
    ]
  );
};
