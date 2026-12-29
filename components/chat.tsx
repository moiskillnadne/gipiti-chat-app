"use client";

import { useChat } from "@ai-sdk/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { track } from "@/client/shared/analytics/analytics";
import { api } from "@/client/shared/api/orpc-client";
import { getChatVotesKey } from "@/client/shared/api/swr-keys";
import { ChatHeader } from "@/components/chat-header";
import { withStreamLiveness } from "@/components/chat-stream-liveness";
import { useChatSession } from "@/components/projects/chat/chat-session-context";
import { QuestionsContext } from "@/components/questions/questions-context";
import { usePendingQuestions } from "@/components/questions/use-pending-questions";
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
import { useModel } from "@/contexts/model-context";
import { useAutoResume } from "@/hooks/use-auto-resume";
import { useChatStop } from "@/hooks/use-chat-stop";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";
import { fetchWithErrorHandlers, generateUUID } from "@/lib/utils";
import { MediaLightboxProvider } from "./elements/media-lightbox-provider";
import { Messages } from "./messages";
import { MultimodalInput } from "./multimodal-input";
import { type ChatErrorControls, useChatErrors } from "./use-chat-errors";
import {
  type ReconnectBridge,
  type UseChatReconnectResult,
  useChatReconnect,
} from "./use-chat-reconnect";
import { useChatRetry } from "./use-chat-retry";
import { useChatStreamEvents } from "./use-chat-stream-events";
import { useChatTransport } from "./use-chat-transport";
import { useLandingDraft } from "./use-landing-draft";
import { useLoopSettlement } from "./use-loop-settlement";
import { useMessageSentReporter } from "./use-message-sent-reporter";
import { useModelSwitch } from "./use-model-switch";
import { useProjectHandover } from "./use-project-handover";
import { useRefreshStaleEmptyChat } from "./use-refresh-stale-empty-chat";
import { useSendRecovery } from "./use-send-recovery";
import { useSettledActions, useSettledSend } from "./use-settled-actions";

/** The chat's fetch: error handling, and a watchdog on the bytes of a stream. */
const watchedFetch = withStreamLiveness(fetchWithErrorHandlers);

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
  const t = useTranslations("chat");
  const tCommon = useTranslations("common");
  const { lockModel, releaseModelLock } = useModel();
  const [input, setInput] = useState<string>("");
  const { attachments, setAttachments, uploadsPendingRef, onSelectModel } =
    useModelSwitch(id);
  const messageCountRef = useRef(initialMessages.length);
  // True once the server took the current request (an ok response or its
  // first stream part). A failure after that point means the turn is the
  // server's, so the user must not be told to send it again. A ref, not
  // `status`: `status` is throttled and can lag behind the stream.
  const hasStreamStartedRef = useRef(false);
  const {
    trackSubmission,
    clearPending,
    holdPending,
    releasePending,
    resetResponseStatus,
    recordResponses,
    shouldCheckServer,
    getRequestStartedAt,
    getPendingMessageId,
    recover,
  } = useSendRecovery({
    input,
    attachments,
    setInput,
    setAttachments,
    hasStreamStartedRef,
  });
  const [usage, setUsage] = useState<AppUsage | undefined>(initialLastContext);
  const [showQuotaExceededDialog, setShowQuotaExceededDialog] = useState(false);

  // Use ref to avoid closure issues in prepareSendMessagesRequest
  const lastGenerationIdRef = useRef<string | undefined>(undefined);

  // Set by the composer: gives focus back to it after a retry.
  const composerFocusRef = useRef<(() => void) | null>(null);
  // What the error handler needs from `useChat`, which is created below it.
  const errorControlsRef = useRef<ChatErrorControls | null>(null);
  // The reconnect needs `useChat`'s outputs, so the hooks built before it
  // reach it through these refs.
  const reconnectRef = useRef<UseChatReconnectResult | null>(null);
  const reconnectBridgeRef = useRef<ReconnectBridge | null>(null);
  // The user message the reconnect request asks about (read by the transport).
  const afterMessageIdRef = useRef<string | null>(null);
  const {
    handleError,
    inlineError,
    clearInlineError,
    showInlineError,
    settleSendCheck,
  } = useChatErrors({
    chatId: id,
    hasStreamStartedRef,
    controlsRef: errorControlsRef,
    reconnectRef: reconnectBridgeRef,
    shouldCheckServer,
    getRequestStartedAt,
    getPendingMessageId,
    holdPending,
    releasePending,
    recover,
    onSendUndone: releaseModelLock,
    onQuotaExceeded: () => {
      track("paywall_shown", { surface: "quota_dialog" });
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
    abortResumedRead,
    hasTurnId,
    beginTurn,
    rememberTurn,
  } = useChatStop({
    baseFetch: watchedFetch,
    chatId: id,
    stop: () => stopRef.current(),
  });

  const { onData, onFinish, settleTurn, applyMessageEffects } =
    useChatStreamEvents({
      hasStreamStartedRef,
      clearPending,
      lastGenerationIdRef,
      reconnectRef,
      controlsRef: errorControlsRef,
      setUsage,
      rememberTurn,
    });

  const transport = useChatTransport({
    fetch: recordResponses(fetchWithResumeAbort),
    onSendPrepared: async () => {
      lockModel(); // every request passes here
      // A late stop request must never hit the next turn.
      await waitForPendingStop();
      hasStreamStartedRef.current = false;
      resetResponseStatus();
    },
    beginTurn,
    afterMessageIdRef,
    lastGenerationIdRef,
  });

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    regenerate,
    resumeStream,
  } = useChat<ChatMessage>({
    id,
    messages: initialMessages,
    throttle: 100,
    generateId: generateUUID,
    transport,
    onData,
    onFinish,
    onError: handleError,
  });

  stopRef.current = stop;
  messageCountRef.current = messages.length;
  useRefreshStaleEmptyChat(id, initialMessages.length, messages.length);
  errorControlsRef.current = {
    setMessages,
    messageCount: messages.length,
    lastMessageRole: messages.at(-1)?.role,
  };

  const onSettled = useLoopSettlement({
    showInlineError,
    settleSendCheck,
    settleTurn,
  });
  const reconnect = useChatReconnect({
    chatId: id,
    messages,
    setMessages,
    resumeStream,
    afterMessageIdRef,
    hasStreamStartedRef,
    abortRead: () => {
      stopRef.current().catch(() => {
        // stop() only aborts local fetches.
      });
      abortResumedRead();
    },
    onAnswerMessages: applyMessageEffects,
    onSettled,
  });
  reconnectRef.current = reconnect;
  reconnectBridgeRef.current = reconnect.bridge;
  const startMountResume = useCallback(
    () => reconnect.bridge.start("mount"),
    [reconnect.bridge]
  );

  const { regenerateSettled, handleStopTurn, isReplacingAnswers } =
    useSettledActions({
      reconnect,
      regenerate,
      setMessages,
      handleStop,
      hasTurnId,
    });

  // The error row goes away as soon as the next request starts.
  useEffect(() => {
    if (status === "submitted" || status === "streaming") {
      clearInlineError();
    }
  }, [status, clearInlineError]);

  const focusComposer = useCallback(() => composerFocusRef.current?.(), []);

  const { retry, isRetrying } = useChatRetry({
    chatId: id,
    messages,
    status,
    setMessages,
    regenerate: regenerateSettled,
    isReplacingAnswers,
    onRetryStart: clearInlineError,
    focusComposer,
  });

  const reportMessageSent = useMessageSentReporter();

  const sendTrackedMessage = useSettledSend({
    reconnect,
    sendMessage,
    trackSubmission,
    messageCountRef,
    onMessageSend: reportMessageSent,
  });

  useProjectHandover({
    chatId: id,
    isNewChat: initialMessages.length === 0,
    send: sendTrackedMessage,
    setInput,
    setAttachments,
  });

  const { showChatAddress } = useChatSession();
  const searchParams = useSearchParams();
  // Fills the composer; the user presses send. The prompt library writes
  // `prefill`; `query` is the name of older links.
  const prefill = searchParams.get("prefill") ?? searchParams.get("query");

  const [hasPrefilled, setHasPrefilled] = useState(false);

  useEffect(() => {
    if (prefill && !hasPrefilled) {
      setInput(prefill);
      setHasPrefilled(true);
      showChatAddress(id);
    }
  }, [prefill, hasPrefilled, id, showChatAddress]);

  useLandingDraft({
    chatId: id,
    isNewChat: initialMessages.length === 0,
    prefill,
    hasPrefilled,
    input,
    messageCount: messages.length,
    setInput,
  });

  const { data: votesResponse } = useSWR(
    messages.length >= 2 ? getChatVotesKey(id) : null,
    () => api.chats.votes.list({ chatId: id })
  );
  const votes = votesResponse?.items;

  useAutoResume({
    autoResume,
    initialMessages,
    startMountResume,
  });

  const { composerQuestions, rowState } = usePendingQuestions({
    messages,
    status,
    isReadonly,
    isBusy: reconnect.activeSource !== null || inlineError !== null,
    hasDraft: input.trim() !== "" || attachments.length > 0,
  });

  return (
    <>
      <MediaLightboxProvider messages={messages}>
        <div className="overscroll-behavior-contain flex h-dvh min-w-0 touch-pan-y flex-col bg-background">
          <ChatHeader
            hasMessages={messages.length > 0}
            onFocusComposer={focusComposer}
          />

          <QuestionsContext.Provider value={rowState}>
            <Suspense fallback={<div className="flex-1" />}>
              <Messages
                chatId={id}
                inlineError={
                  status === "error" || status === "ready" ? inlineError : null
                }
                isReadonly={isReadonly}
                isRetrying={isRetrying}
                messages={messages}
                onRetry={retry}
                onStop={handleStopTurn}
                reconnectSource={reconnect.activeSource}
                regenerate={regenerateSettled}
                setMessages={setMessages}
                status={status}
                votes={votes}
              />
            </Suspense>
          </QuestionsContext.Provider>

          <div className="sticky bottom-0 z-1 mx-auto flex w-full max-w-4xl gap-2 border-t-0 bg-background px-2 pb-3 md:px-4 md:pb-4">
            {!isReadonly && (
              <MultimodalInput
                attachments={attachments}
                chatId={id}
                focusRef={composerFocusRef}
                input={input}
                onSelectModel={onSelectModel}
                questions={composerQuestions}
                sendMessage={sendTrackedMessage}
                setAttachments={setAttachments}
                setInput={setInput}
                status={reconnect.activeSource ? "submitted" : status}
                stop={handleStopTurn}
                uploadsPendingRef={uploadsPendingRef}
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
                track("paywall_cta_clicked", { surface: "quota_dialog" });
                window.location.href = "/account";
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
