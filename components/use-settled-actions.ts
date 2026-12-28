"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { type RefObject, useCallback, useRef } from "react";

import { regenerateLiveTail } from "@/components/chat-regenerate";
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
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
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
  setMessages,
  handleStop,
  hasTurnId,
}: SettledActionsParams): {
  regenerateSettled: UseChatHelpers<ChatMessage>["regenerate"];
  handleStopTurn: () => void;
  /** The last request for this question was to replace its answers. */
  isReplacingAnswers: (questionId: string) => boolean;
} => {
  const { cancelAndSettle, noteRemovedAnswers, stopReconnect } = reconnect;

  const rereadBalanceLater = useDelayedBalanceReread();

  // Kept until another question is regenerated: a retry after a failed
  // regenerate sends the same question and has nothing left on screen.
  const replacedQuestionIdRef = useRef<string | null>(null);
  const isReplacingAnswers = useCallback(
    (questionId: string) => replacedQuestionIdRef.current === questionId,
    []
  );

  const regenerateSettled = useCallback<
    UseChatHelpers<ChatMessage>["regenerate"]
  >(
    async (options) => {
      await cancelAndSettle();
      // The server removes the old answer only when the new one is saved: until
      // then, a `finished` of only the removed answers is not the new one.
      return regenerateLiveTail({
        setMessages,
        regenerate,
        options,
        noteRemovedAnswers,
        onReplace: (questionId) => {
          replacedQuestionIdRef.current = questionId;
        },
      });
    },
    [cancelAndSettle, noteRemovedAnswers, setMessages, regenerate]
  );

  const handleStopTurn = useCallback(() => {
    // Without a turn id (a page opened on an unanswered message, no replay yet)
    // Stop cannot tell the server which turn to end: it keeps running. The
    // loop then ends with the "connection lost" row instead of silence.
    stopReconnect(hasTurnId());
    handleStop();
    rereadBalanceLater();
  }, [stopReconnect, hasTurnId, handleStop, rereadBalanceLater]);

  return { regenerateSettled, handleStopTurn, isReplacingAnswers };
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
