"use client";

import { DefaultChatTransport } from "ai";
import { useState } from "react";

import { useModelRefs } from "@/contexts/model-context";
import { useProjectRef } from "@/contexts/project-context";
import { useWebSearchRef } from "@/contexts/web-search-context";
import type { ChatMessage } from "@/lib/types";

type UseChatTransportParams = {
  /** Wraps the base fetch: records what a chat POST was answered with. */
  fetch: typeof fetch;
  /** A new request is about to be sent. */
  onSendPrepared: () => Promise<void> | void;
  /** Mints the id of the new turn. */
  beginTurn: () => string;
  /** The user message a reconnect request asks the server about. */
  afterMessageIdRef: { current: string | null };
  lastGenerationIdRef: { current: string | undefined };
};

/**
 * The chat transport. `useChat` keeps the first one it gets, so everything the
 * request needs is read through refs when it is made.
 */
export const useChatTransport = ({
  fetch: transportFetch,
  onSendPrepared,
  beginTurn,
  afterMessageIdRef,
  lastGenerationIdRef,
}: UseChatTransportParams): DefaultChatTransport<ChatMessage> => {
  const {
    modelIdRef,
    thinkingSettingRef,
    imageGenSettingRef,
    videoGenSettingRef,
  } = useModelRefs();
  const { projectIdRef } = useProjectRef();
  const { webSearchEnabledRef } = useWebSearchRef();

  const [transport] = useState(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: "/api/chat",
        fetch: transportFetch,
        // The default is `${api}/${chatId}/stream`; the server also wants to
        // know which message the reconnect is about.
        prepareReconnectToStreamRequest: ({ id: chatId }) =>
          afterMessageIdRef.current
            ? {
                api: `/api/chat/${chatId}/stream?afterMessageId=${encodeURIComponent(afterMessageIdRef.current)}`,
              }
            : {},
        async prepareSendMessagesRequest(request) {
          await onSendPrepared();
          const body = {
            id: request.id,
            turnId: beginTurn(),
            message: request.messages.at(-1),
            selectedChatModel: modelIdRef.current,
            thinkingSetting: thinkingSettingRef.current,
            ...(imageGenSettingRef.current && {
              imageGenSetting: imageGenSettingRef.current,
            }),
            ...(videoGenSettingRef.current && {
              videoGenSetting: videoGenSettingRef.current,
            }),
            ...(lastGenerationIdRef.current && {
              previousGenerationId: lastGenerationIdRef.current,
            }),
            ...(projectIdRef.current && {
              selectedProjectId: projectIdRef.current,
            }),
            webSearchEnabled: webSearchEnabledRef.current,
            ...request.body,
          };
          return { body };
        },
      })
  );

  return transport;
};
