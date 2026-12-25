"use client";

import { DefaultChatTransport } from "ai";
import { useState } from "react";
import { useChatSession } from "@/components/projects/chat/chat-session-context";
import { buildProjectFields } from "@/components/projects/chat/request-fields";
import { watchSend } from "@/components/projects/chat/watch-send";
import { useProjectRef } from "@/contexts/project-context";
import { useIsProjectsRedesign } from "@/contexts/projects-redesign-context";
import { useModelRefs } from "@/contexts/use-model-refs";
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
 * The chat transport. It is created once, so everything a request needs is
 * read through refs when the request is made.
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
  // Both stay the same for the life of the chat, as the transport does.
  const isProjectsRedesign = useIsProjectsRedesign();
  const session = useChatSession();

  const [transport] = useState(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: "/api/chat",
        fetch: watchSend(transportFetch, session),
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
          session.sendStarted();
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
            ...buildProjectFields(isProjectsRedesign, projectIdRef.current),
            webSearchEnabled: webSearchEnabledRef.current,
            ...request.body,
          };
          return { body };
        },
      })
  );

  return transport;
};
