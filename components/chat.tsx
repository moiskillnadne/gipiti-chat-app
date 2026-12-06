"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { api } from "@/client/shared/api/orpc-client";
import {
  BILLING_BALANCE_SWR_KEY,
  getChatHistoryKey,
  getChatVotesKey,
} from "@/client/shared/api/swr-keys";
import { ChatHeader } from "@/components/chat-header";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useModel, useModelRefs } from "@/contexts/model-context";
import { useProjectRef } from "@/contexts/project-context";
import { useWebSearchRef } from "@/contexts/web-search-context";
import { useAutoResume } from "@/hooks/use-auto-resume";
import { useChatStop } from "@/hooks/use-chat-stop";
import { useTranslations } from "@/lib/i18n/translate";
import {
  isInterruptedMessage,
  markLastAssistantInterrupted,
  markLastAssistantStopped,
} from "@/lib/messages/interrupted";
import type { Attachment, ChatMessage } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";
import { generateUUID } from "@/lib/utils";
import type { OutgoingMessage } from "./chat-send-recovery";
import { useDataStream } from "./data-stream-provider";
import { MediaLightboxProvider } from "./elements/media-lightbox-provider";
import { Messages } from "./messages";
import { MultimodalInput } from "./multimodal-input";
import { type ChatErrorControls, useChatErrors } from "./use-chat-errors";
import { useChatRetry } from "./use-chat-retry";
import { useSendRecovery } from "./use-send-recovery";

export function Chat({
  id,
  initialMessages,
  isReadonly,
  autoResume,
  initialLastContext,
}: {
  id: string;
  initialMessages: ChatMessage[];
  isReadonly: boolean;
  autoResume: boolean;
  initialLastContext?: AppUsage;
}) {
  const { mutate } = useSWRConfig();
  const { setDataStream } = useDataStream();
  const t = useTranslations("chat");
  const tCommon = useTranslations("common");

  // Use model context for stable refs
  const {
    modelIdRef,
    thinkingSettingRef,
    imageGenSettingRef,
    videoGenSettingRef,
  } = useModelRefs();
  const { setIsEmptyChat, persistPendingModelChange } = useModel();
  const { projectIdRef } = useProjectRef();
  const { webSearchEnabledRef } = useWebSearchRef();

  const [input, setInput] = useState<string>("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const messageCountRef = useRef(initialMessages.length);
  // True once the server took the current request (an ok response or its
  // first stream part). A failure after that point means the turn is the
  // server's, so the user must not be told to send it again. A ref, not
  // `status`: `status` is throttled and can lag behind the stream.
  const hasStreamStartedRef = useRef(false);
  const {
    trackSubmission,
    clearPending,
    resetResponseStatus,
    recordResponses,
    recover,
  } = useSendRecovery({
    input,
    attachments,
    setInput,
    setAttachments,
    hasStreamStartedRef,
  });
  // Set when a failed first send was taken back: the chat is new again.
  const wasFirstSendUndoneRef = useRef(false);
  const [usage, setUsage] = useState<AppUsage | undefined>(initialLastContext);
  const [showQuotaExceededDialog, setShowQuotaExceededDialog] = useState(false);

  // Use ref to avoid closure issues in prepareSendMessagesRequest
  const lastGenerationIdRef = useRef<string | undefined>(undefined);

  // Set by the composer: gives focus back to it after a retry.
  const composerFocusRef = useRef<(() => void) | null>(null);
  // What the error handler needs from `useChat`, which is created below it.
  const errorControlsRef = useRef<ChatErrorControls | null>(null);
  const {
    handleError,
    inlineError,
    clearInlineError,
    markResumeStart,
    markResumeEnd,
    markSendStart,
  } = useChatErrors({
    chatId: id,
    hasStreamStartedRef,
    controlsRef: errorControlsRef,
    recover,
    onSendUndone: (isChatEmptyAgain) => {
      wasFirstSendUndoneRef.current = isChatEmptyAgain;
    },
    onQuotaExceeded: () => {
      setShowQuotaExceededDialog(true);
      errorControlsRef.current?.setMessages((previous) => [
        ...previous,
        {
          id: generateUUID(),
          role: "assistant",
          parts: [{ type: "text", text: t("errors.quotaExceededAssistant") }],
          createdAt: new Date(),
        } as ChatMessage,
      ]);
    },
  });

  // `stop` comes from useChat below; the hook is wired through a ref-backed
  // callback so the transport can be built before useChat returns.
  const stopRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const {
    handleStop,
    waitForPendingStop,
    fetchWithResumeAbort,
    beginTurn,
    rememberTurn,
  } = useChatStop({
    chatId: id,
    stop: () => stopRef.current(),
  });

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    regenerate,
    resumeStream,
    clearError,
  } = useChat<ChatMessage>({
    id,
    messages: initialMessages,
    experimental_throttle: 100,
    generateId: generateUUID,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      fetch: recordResponses(fetchWithResumeAbort),
      async prepareSendMessagesRequest(request) {
        // A late stop request must never hit the next turn.
        await waitForPendingStop();
        hasStreamStartedRef.current = false;
        resetResponseStatus();
        markSendStart();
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
    }),
    onData: (dataPart) => {
      hasStreamStartedRef.current = true;
      clearPending();
      setDataStream((ds) => (ds ? [...ds, dataPart] : []));
      if (dataPart.type === "data-usage") {
        setUsage(dataPart.data);
      }
      if (dataPart.type === "data-turnId") {
        rememberTurn(dataPart.data);
      }
      if (dataPart.type === "data-imageGenerationFinish") {
        const generationId = dataPart.data.responseId;
        if (generationId && typeof generationId === "string") {
          lastGenerationIdRef.current = generationId;
        }
      }
      // The unified media-generation lifecycle part carries the provider
      // generation id on completion; keep it for multi-turn image editing.
      if (
        dataPart.type === "data-mediaGeneration" &&
        dataPart.data.status === "done" &&
        dataPart.data.mediaType === "image"
      ) {
        const generationId = dataPart.data.generationId;
        if (generationId && typeof generationId === "string") {
          lastGenerationIdRef.current = generationId;
        }
      }
    },
    onFinish: ({ isAbort, message }) => {
      hasStreamStartedRef.current = false;
      clearPending();
      const isChatNewAgain = wasFirstSendUndoneRef.current;
      wasFirstSendUndoneRef.current = false;
      if (isAbort) {
        setMessages(markLastAssistantStopped);
      } else if (isInterruptedMessage(message)) {
        // A stop the server made (time limit): same cleanup as the saved copy.
        setMessages(markLastAssistantInterrupted);
      }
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
    onError: handleError,
  });

  stopRef.current = stop;
  messageCountRef.current = messages.length;
  errorControlsRef.current = {
    setMessages,
    clearError,
    messageCount: messages.length,
  };

  // The error row goes away as soon as the next request starts.
  useEffect(() => {
    if (status === "submitted" || status === "streaming") {
      clearInlineError();
    }
  }, [status, clearInlineError]);

  const { retry, isRetrying } = useChatRetry({
    chatId: id,
    messages,
    status,
    setMessages,
    regenerate,
    onRetryStart: clearInlineError,
    focusComposer: () => composerFocusRef.current?.(),
  });

  const resumeTrackedStream = useCallback(() => {
    markResumeStart();
    return resumeStream().finally(markResumeEnd);
  }, [markResumeStart, markResumeEnd, resumeStream]);

  const sendTrackedMessage = useCallback(
    (message: OutgoingMessage) =>
      sendMessage(trackSubmission(message, messageCountRef.current === 0)),
    [sendMessage, trackSubmission]
  );

  const searchParams = useSearchParams();
  const query = searchParams.get("query");
  // `prefill` fills the composer without sending (used by the prompt library
  // "Use in new chat" flow); `query` auto-sends.
  const prefill = searchParams.get("prefill");

  const [hasAppendedQuery, setHasAppendedQuery] = useState(false);
  const [hasPrefilled, setHasPrefilled] = useState(false);

  useEffect(() => {
    setIsEmptyChat(initialMessages.length === 0);
  }, [initialMessages.length, setIsEmptyChat]);

  useEffect(() => {
    if (query && !hasAppendedQuery) {
      sendTrackedMessage({
        role: "user" as const,
        parts: [{ type: "text", text: query }],
      });

      setHasAppendedQuery(true);
      window.history.replaceState({}, "", `/chat/${id}`);
    }
  }, [query, sendTrackedMessage, hasAppendedQuery, id]);

  useEffect(() => {
    if (prefill && !hasPrefilled) {
      setInput(prefill);
      setHasPrefilled(true);
      window.history.replaceState({}, "", `/chat/${id}`);
    }
  }, [prefill, hasPrefilled, id]);

  const { data: votesResponse } = useSWR(
    messages.length >= 2 ? getChatVotesKey(id) : null,
    () => api.chats.votes.list({ chatId: id })
  );
  const votes = votesResponse?.items;

  useAutoResume({
    autoResume,
    initialMessages,
    resumeStream: resumeTrackedStream,
    setMessages,
  });

  return (
    <>
      <MediaLightboxProvider messages={messages}>
        <div className="overscroll-behavior-contain flex h-dvh min-w-0 touch-pan-y flex-col bg-background">
          <ChatHeader chatId={id} isReadonly={isReadonly} />

          <Suspense fallback={<div className="flex-1" />}>
            <Messages
              chatId={id}
              inlineError={status === "error" ? inlineError : null}
              isReadonly={isReadonly}
              isRetrying={isRetrying}
              messages={messages}
              onRetry={retry}
              onStop={handleStop}
              regenerate={regenerate}
              setMessages={setMessages}
              status={status}
              votes={votes}
            />
          </Suspense>

          <div className="sticky bottom-0 z-1 mx-auto flex w-full max-w-4xl gap-2 border-t-0 bg-background px-2 pb-3 md:px-4 md:pb-4">
            {!isReadonly && (
              <MultimodalInput
                attachments={attachments}
                chatId={id}
                focusRef={composerFocusRef}
                input={input}
                sendMessage={sendTrackedMessage}
                setAttachments={setAttachments}
                setInput={setInput}
                status={status}
                stop={handleStop}
                usage={usage}
              />
            )}
          </div>
        </div>
      </MediaLightboxProvider>

      <AlertDialog
        onOpenChange={setShowQuotaExceededDialog}
        open={showQuotaExceededDialog}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("quota.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("quota.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("buttons.close")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                window.location.href = "/subscription";
              }}
            >
              {t("quota.upgradeButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
