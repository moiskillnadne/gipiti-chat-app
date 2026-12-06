import type { UseChatHelpers } from "@ai-sdk/react";
import { useCallback, useRef, useState } from "react";

import {
  type ChatErrorPresentation,
  decideErrorPresentation,
  isExpectedResumeMiss,
} from "@/components/chat-error-presentation";
import type { InlineChatError } from "@/components/chat-error-row";
import {
  type ChatErrorKind,
  describeChatError,
  resolveChatErrorText,
} from "@/components/chat-error-view";
import type { SendRecoveryDecision } from "@/components/chat-send-recovery";
import { toast } from "@/components/toast";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";

/** What the error handler needs from `useChat`, which is created after it. */
export type ChatErrorControls = {
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  clearError: UseChatHelpers<ChatMessage>["clearError"];
  messageCount: number;
};

type UseChatErrorsParams = {
  chatId: string;
  hasStreamStartedRef: { current: boolean };
  controlsRef: { current: ChatErrorControls | null };
  /** Takes back a failed send when the server provably did not save it. */
  recover: (
    errorKind: ChatErrorKind,
    hasStreamStarted: boolean
  ) => SendRecoveryDecision;
  /** The failed first send was taken back: the chat is new again. */
  onSendUndone: (isChatEmptyAgain: boolean) => void;
  onQuotaExceeded: () => void;
};

type UseChatErrorsResult = {
  handleError: (error: unknown) => void;
  inlineError: InlineChatError | null;
  clearInlineError: () => void;
  /** Call right before the mount-time resume: its failure is never shown. */
  markResumeStart: () => void;
  /** Call when the resume request ends, whatever the outcome. */
  markResumeEnd: () => void;
  /** Call when a new request is prepared. */
  markSendStart: () => void;
};

/**
 * The one place a failed chat request is turned into what the user sees:
 * a row in the transcript, a toast, the quota dialog or nothing.
 */
export const useChatErrors = ({
  chatId,
  hasStreamStartedRef,
  controlsRef,
  recover,
  onSendUndone,
  onQuotaExceeded,
}: UseChatErrorsParams): UseChatErrorsResult => {
  const tErrors = useTranslations("errors");
  const [inlineError, setInlineError] = useState<InlineChatError | null>(null);
  const isResumeRef = useRef(false);

  const markResumeStart = useCallback(() => {
    isResumeRef.current = true;
    hasStreamStartedRef.current = false;
  }, [hasStreamStartedRef]);

  const markResumeEnd = useCallback(() => {
    isResumeRef.current = false;
  }, []);

  const markSendStart = useCallback(() => {
    isResumeRef.current = false;
  }, []);

  const clearInlineError = useCallback(() => setInlineError(null), []);

  const handleError = useCallback(
    (error: unknown) => {
      const controls = controlsRef.current;
      const origin = isResumeRef.current ? "resume" : "send";
      isResumeRef.current = false;

      const hasStreamStarted = hasStreamStartedRef.current;
      const view = describeChatError(error, { hasStreamStarted });
      const hasMessages = (controls?.messageCount ?? 0) > 0;

      if (origin === "resume") {
        const resumePresentation = decideErrorPresentation({
          kind: view.kind,
          origin,
          wasSendUndone: false,
          hasMessages,
          hasStreamStarted,
          code: view.logContext.code,
        });
        if (resumePresentation === "silent") {
          // A resume with nothing to resume (404) is normal; anything else is
          // worth a log line, but never a send-failure message.
          if (!isExpectedResumeMiss(view.logContext.code)) {
            clientLog.error("chat_resume_error", {
              chatId,
              ...view.logContext,
            });
          }
          // `onError` runs before the SDK sets the status to "error", and
          // `clearError` acts only in that status: leave it for a microtask.
          queueMicrotask(() => controls?.clearError());
          return;
        }
      }

      clientLog.error("chat_error", { chatId, ...view.logContext });

      const recovery = recover(view.kind, hasStreamStarted);
      if (recovery.shouldUndo) {
        controls?.setMessages((previous) =>
          previous.filter((message) => message.id !== recovery.messageId)
        );
        onSendUndone(recovery.isChatEmptyAgain);
      }

      const presentation: ChatErrorPresentation = decideErrorPresentation({
        kind: view.kind,
        origin,
        wasSendUndone: recovery.shouldUndo,
        hasMessages,
        hasStreamStarted,
        code: view.logContext.code,
      });
      const text = resolveChatErrorText(view, tErrors);

      if (presentation === "dialog") {
        onQuotaExceeded();
      } else if (presentation === "inline") {
        setInlineError({ text, isRetryable: view.isRetryable });
      } else if (presentation === "toast") {
        toast({ type: "error", description: text });
      }
    },
    [
      chatId,
      controlsRef,
      hasStreamStartedRef,
      onQuotaExceeded,
      onSendUndone,
      recover,
      tErrors,
    ]
  );

  return {
    handleError,
    inlineError,
    clearInlineError,
    markResumeStart,
    markResumeEnd,
    markSendStart,
  };
};
