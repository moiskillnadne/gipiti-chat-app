"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { DataUIPart } from "ai";
import { type Dispatch, type SetStateAction, useCallback } from "react";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";

import {
  BILLING_BALANCE_SWR_KEY,
  getChatHistoryKey,
  isProjectChatsKey,
} from "@/client/shared/api/swr-keys";
import type { ChatHistoryPages } from "@/components/chat-history-cache";
import { decideReconnect, describeTurnEnd } from "@/components/chat-reconnect";
import {
  followChatTitle,
  getFirstTurnPlaceholder,
} from "@/components/follow-chat-title";
import type { UseChatReconnectResult } from "@/components/use-chat-reconnect";
import { useModel } from "@/contexts/model-context";
import { findLastAssistantModelId } from "@/lib/chat/chat-model";
import {
  isInterruptedMessage,
  markLastAssistantInterrupted,
  markLastAssistantStopped,
} from "@/lib/messages/interrupted";
import type { ChatMessage, CustomUIDataTypes } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";

type UseChatStreamEventsParams = {
  chatId: string;
  /** The messages on screen now. */
  messagesRef: { current: ChatMessage[] };
  hasStreamStartedRef: { current: boolean };
  clearPending: () => void;
  lastGenerationIdRef: { current: string | undefined };
  /** The reconnect, built after `useChat`: read when an event arrives. */
  reconnectRef: { current: UseChatReconnectResult | null };
  controlsRef: {
    current: { setMessages: UseChatHelpers<ChatMessage>["setMessages"] } | null;
  };
  setUsage: Dispatch<SetStateAction<AppUsage | undefined>>;
  rememberTurn: (turnId: string) => void;
};

type StreamFinish = {
  isAbort: boolean;
  isError: boolean;
  finishReason?: string;
  message: ChatMessage;
};

type UseChatStreamEvents = {
  onData: (dataPart: DataUIPart<CustomUIDataTypes>) => void;
  onFinish: (info: StreamFinish) => void;
  /** The end-of-turn work for a turn a loop held. */
  settleTurn: () => void;
  /** Applies what a live stream's parts would set, for recovered messages. */
  applyMessageEffects: (messages: ChatMessage[]) => void;
};

/**
 * What `useChat` does with its stream parts (`onData`) and with a request
 * that ended (`onFinish`). Turn-state and keep-alive parts go to the
 * reconnect and nothing else reads them; a request that was a
 * reconnect attempt is handed to it, and only a turn that really ended gets
 * the end-of-turn work (history and balance refresh).
 */
export const useChatStreamEvents = ({
  chatId,
  messagesRef,
  hasStreamStartedRef,
  clearPending,
  lastGenerationIdRef,
  reconnectRef,
  controlsRef,
  setUsage,
  rememberTurn,
}: UseChatStreamEventsParams): UseChatStreamEvents => {
  const { mutate } = useSWRConfig();
  const { adoptServerModel } = useModel();

  /** The turn is over (or a loop that held it ended): refresh what depends on it, once. */
  const settleTurn = useCallback(() => {
    const refreshHistory = (): Promise<ChatHistoryPages> => {
      mutate(isProjectChatsKey);
      return mutate<ChatHistoryPages>(unstable_serialize(getChatHistoryKey));
    };
    const placeholderTitle = getFirstTurnPlaceholder(messagesRef.current);
    refreshHistory()
      .then((initialPages) =>
        placeholderTitle === null
          ? undefined
          : followChatTitle({
              chatId,
              placeholderTitle,
              initialPages,
              refreshPages: refreshHistory,
            })
      )
      .catch(() => {
        // The list shows its own read errors; a late title is no reason for more.
      });
    // Refresh balance/spend so the composer spend banner re-evaluates its
    // 50%/75% thresholds after this message's charge is recorded.
    mutate(BILLING_BALANCE_SWR_KEY);
  }, [chatId, messagesRef, mutate]);

  /** What a part of the answer sets besides the message itself. */
  const applyPartEffects = useCallback(
    (part: ChatMessage["parts"][number]): void => {
      if (part.type === "data-usage") {
        setUsage(part.data);
      }
      if (part.type === "data-imageGenerationFinish") {
        const generationId = part.data.responseId;
        if (generationId && typeof generationId === "string") {
          lastGenerationIdRef.current = generationId;
        }
      }
      // The unified media-generation lifecycle part carries the provider
      // generation id on completion; keep it for multi-turn image editing.
      if (
        part.type === "data-mediaGeneration" &&
        part.data.status === "done" &&
        part.data.mediaType === "image"
      ) {
        const generationId = part.data.generationId;
        if (generationId && typeof generationId === "string") {
          lastGenerationIdRef.current = generationId;
        }
      }
    },
    [lastGenerationIdRef, setUsage]
  );

  /** A recovered answer arrives as stored messages: same effects as a live stream. */
  const applyMessageEffects = useCallback(
    (messages: ChatMessage[]): void => {
      for (const message of messages) {
        for (const part of message.parts) {
          applyPartEffects(part);
        }
      }
      // An answer read from the database binds the chat to its model, as the
      // `data-modelId` part of a live stream does; the last answer wins.
      const answerModelId = findLastAssistantModelId(
        messages.map(({ role, metadata }) => ({
          role,
          modelId: metadata?.modelId ?? null,
        }))
      );
      if (answerModelId) {
        adoptServerModel(answerModelId);
      }
    },
    [adoptServerModel, applyPartEffects]
  );

  const onData = useCallback(
    (dataPart: DataUIPart<CustomUIDataTypes>): void => {
      if (reconnectRef.current?.handleData(dataPart)) {
        return;
      }
      hasStreamStartedRef.current = true;
      clearPending();
      if (dataPart.type === "data-turnId") {
        rememberTurn(dataPart.data);
      }
      if (dataPart.type === "data-modelId") {
        adoptServerModel(dataPart.data);
      }
      applyPartEffects(dataPart as ChatMessage["parts"][number]);
    },
    [
      adoptServerModel,
      applyPartEffects,
      clearPending,
      hasStreamStartedRef,
      reconnectRef,
      rememberTurn,
    ]
  );

  const onFinish = useCallback(
    ({ isAbort, isError, finishReason, message }: StreamFinish): void => {
      hasStreamStartedRef.current = false;
      clearPending();
      const reconnect = reconnectRef.current;
      const isReplay =
        reconnect?.noteFinish({ isAbort, finishReason, message }) ?? false;

      const setMessages = controlsRef.current?.setMessages;
      if (isAbort) {
        setMessages?.(markLastAssistantStopped);
      } else if (isInterruptedMessage(message)) {
        // A stop the server made (time limit): same cleanup as the saved copy.
        setMessages?.(markLastAssistantInterrupted);
      }

      // A replay never starts another loop: the loop decides what is next.
      if (isReplay) {
        return;
      }
      // The body ended without the turn ending: reconnect. A failure is
      // judged in `onError`, which started its loop itself.
      const isCut =
        !isError &&
        decideReconnect({
          errorKind: null,
          isAbort,
          finishReason,
          turnEnd: describeTurnEnd(message),
        });
      if (isCut && reconnect && !reconnect.bridge.isLoopActive()) {
        reconnect.bridge.start("lost_turn");
      }
      // While a loop holds the turn, the loop's end does the end-of-turn work.
      if (!reconnect?.bridge.isLoopActive()) {
        settleTurn();
      }
    },
    [clearPending, controlsRef, settleTurn, hasStreamStartedRef, reconnectRef]
  );

  return { onData, onFinish, settleTurn, applyMessageEffects };
};
