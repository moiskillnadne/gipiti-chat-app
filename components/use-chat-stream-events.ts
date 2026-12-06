"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { DataUIPart } from "ai";
import { type Dispatch, type SetStateAction, useCallback } from "react";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";

import {
  BILLING_BALANCE_SWR_KEY,
  getChatHistoryKey,
} from "@/client/shared/api/swr-keys";
import {
  decideReconnect,
  decideTurnSettlement,
  describeTurnEnd,
} from "@/components/chat-reconnect";
import { useDataStream } from "@/components/data-stream-provider";
import type { UseChatReconnectResult } from "@/components/use-chat-reconnect";
import { useModel } from "@/contexts/model-context";
import {
  isInterruptedMessage,
  markLastAssistantInterrupted,
  markLastAssistantStopped,
} from "@/lib/messages/interrupted";
import type { ChatMessage, CustomUIDataTypes } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";

type UseChatStreamEventsParams = {
  hasStreamStartedRef: { current: boolean };
  clearPending: () => void;
  /** Set when a failed first send was taken back: the chat is new again. */
  wasFirstSendUndoneRef: { current: boolean };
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
 * reconnect and never reach the layout's `dataStream`; a request that was a
 * reconnect attempt is handed to it, and only a turn that really ended gets
 * the end-of-turn work (history and balance refresh, model switch).
 */
export const useChatStreamEvents = ({
  hasStreamStartedRef,
  clearPending,
  wasFirstSendUndoneRef,
  lastGenerationIdRef,
  reconnectRef,
  controlsRef,
  setUsage,
  rememberTurn,
}: UseChatStreamEventsParams): UseChatStreamEvents => {
  const { mutate } = useSWRConfig();
  const { setDataStream } = useDataStream();
  const { setIsEmptyChat, persistPendingModelChange } = useModel();

  /** The turn has an answer (or no more is coming): refresh what depends on it. */
  const finishTurn = useCallback(
    (isChatNewAgain: boolean) => {
      mutate(unstable_serialize(getChatHistoryKey));
      // Refresh balance/spend so the composer spend banner re-evaluates its
      // 50%/75% thresholds after this message's charge is recorded.
      mutate(BILLING_BALANCE_SWR_KEY);
      if (isChatNewAgain) {
        // Nothing was saved: a model switch must stay a local change.
        return;
      }
      setIsEmptyChat(false);
      persistPendingModelChange();
    },
    [mutate, persistPendingModelChange, setIsEmptyChat]
  );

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
    },
    [applyPartEffects]
  );

  const onData = useCallback(
    (dataPart: DataUIPart<CustomUIDataTypes>): void => {
      if (reconnectRef.current?.handleData(dataPart)) {
        return;
      }
      hasStreamStartedRef.current = true;
      clearPending();
      setDataStream((ds) => (ds ? [...ds, dataPart] : []));
      if (dataPart.type === "data-turnId") {
        rememberTurn(dataPart.data);
      }
      applyPartEffects(dataPart as ChatMessage["parts"][number]);
    },
    [
      applyPartEffects,
      clearPending,
      hasStreamStartedRef,
      reconnectRef,
      rememberTurn,
      setDataStream,
    ]
  );

  /** The turn is over (or a loop that held it ended): the end-of-turn work, once. */
  const settleTurn = useCallback((): void => {
    const isChatNewAgain = wasFirstSendUndoneRef.current;
    wasFirstSendUndoneRef.current = false;
    finishTurn(isChatNewAgain);
  }, [finishTurn, wasFirstSendUndoneRef]);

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
      const settlement = decideTurnSettlement({
        isLoopActive: reconnect?.bridge.isLoopActive() ?? false,
        wasFirstSendUndone: wasFirstSendUndoneRef.current,
      });
      if (settlement.action === "finish") {
        wasFirstSendUndoneRef.current = false;
        finishTurn(settlement.isChatNewAgain);
      }
    },
    [
      clearPending,
      controlsRef,
      finishTurn,
      hasStreamStartedRef,
      reconnectRef,
      wasFirstSendUndoneRef,
    ]
  );

  return { onData, onFinish, settleTurn, applyMessageEffects };
};
