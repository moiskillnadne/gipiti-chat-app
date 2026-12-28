import type { UseChatHelpers } from "@ai-sdk/react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { getApiErrorMessageKey } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  getRetryDeleteFromId,
  keepMessagesThrough,
} from "@/components/chat-retry";
import { runRetryFlow } from "@/components/chat-retry-flow";
import { canEditProceedAfterDeleteError } from "@/components/message-edit-errors";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";

type UseChatRetryParams = {
  chatId: string;
  messages: ChatMessage[];
  status: UseChatHelpers<ChatMessage>["status"];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  /** The failed request was a regenerate: its old answer is still stored. */
  isReplacingAnswers: (questionId: string) => boolean;
  /** The retry is about to start a new request: drop the error row. */
  onRetryStart: () => void;
  /** Focus goes back to the composer: the row (and its button) is gone. */
  focusComposer: () => void;
};

type UseChatRetryResult = {
  retry: () => Promise<void>;
  isRetrying: boolean;
};

/**
 * «Повторить» under a failed turn. After a failed first try it does as the
 * message editor does: deletes the last user message and everything after it
 * on the server, keeps the user message in the list and sends it again (the
 * server stores it anew). The failed answer is not looked up by id: client and
 * server agree on it only when the stream got as far as its `start` chunk.
 * After a failed regenerate it only sends again: the old answer is still
 * stored, and the server replaces it once there is a new one.
 */
export const useChatRetry = ({
  chatId,
  messages,
  status,
  setMessages,
  regenerate,
  isReplacingAnswers,
  onRetryStart,
  focusComposer,
}: UseChatRetryParams): UseChatRetryResult => {
  const tErrors = useTranslations("errors");
  const [isRetrying, setIsRetrying] = useState(false);
  const isRetryingRef = useRef(false);
  const stateRef = useRef({ messages, status });
  stateRef.current = { messages, status };

  const getSnapshot = useCallback(
    () => ({
      status: stateRef.current.status,
      lastMessageId: stateRef.current.messages.at(-1)?.id,
    }),
    []
  );

  const retry = useCallback(async () => {
    if (isRetryingRef.current) {
      return;
    }
    isRetryingRef.current = true;
    setIsRetrying(true);

    try {
      const questionId = getRetryDeleteFromId(stateRef.current.messages);
      await runRetryFlow({
        deleteFromId: questionId,
        shouldKeepStoredTail:
          questionId !== null && isReplacingAnswers(questionId),
        before: getSnapshot(),
        getNow: getSnapshot,
        // Known remainder: the server saves a failed turn's partial answer a
        // few seconds after the error chunk, so a very quick retry can still
        // be followed by that late save. A server change in this series drops
        // an answer whose user message was replaced.
        deleteStoredTail: async (messageId) => {
          await api.chats.messages.removeFrom({
            params: { chatId },
            query: { fromMessageId: messageId },
          });
        },
        isNothingToDelete: canEditProceedAfterDeleteError,
        onDeleteFailed: (error) => {
          const errorKey = getApiErrorMessageKey(error);
          toast.error(tErrors("chat.retryFailed"), {
            description: errorKey ? tErrors(errorKey) : undefined,
          });
        },
        keepMessagesThrough: (messageId) =>
          setMessages((previous) => keepMessagesThrough(previous, messageId)),
        start: () => {
          onRetryStart();
          focusComposer();
          // Not awaited: the promise lives as long as the stream. A failure
          // of the new request reaches onError.
          regenerate().catch(() => {
            // Already reported through onError.
          });
        },
      });
    } finally {
      isRetryingRef.current = false;
      setIsRetrying(false);
    }
  }, [
    chatId,
    focusComposer,
    getSnapshot,
    isReplacingAnswers,
    onRetryStart,
    regenerate,
    setMessages,
    tErrors,
  ]);

  return { retry, isRetrying };
};
