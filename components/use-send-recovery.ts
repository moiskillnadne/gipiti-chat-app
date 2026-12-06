import { useCallback, useRef } from "react";

import type { ChatErrorKind } from "@/components/chat-error-view";
import {
  decideSendRecovery,
  extractAttachments,
  extractMessageText,
  hasEmptyComposer,
  type OutgoingMessage,
  type PendingSubmission,
  type SendRecoveryDecision,
} from "@/components/chat-send-recovery";
import type { Attachment } from "@/lib/types";
import { generateUUID, getErrorResponseStatus } from "@/lib/utils";

type FetchFn = typeof fetch;

type UseSendRecoveryParams = {
  input: string;
  attachments: Attachment[];
  setInput: (value: string) => void;
  setAttachments: (value: Attachment[]) => void;
  /** Set to true here when the server accepts the turn (an ok response). */
  hasStreamStartedRef: { current: boolean };
};

type UseSendRecoveryResult = {
  trackSubmission: (
    message: OutgoingMessage,
    wasChatEmpty: boolean
  ) => OutgoingMessage;
  clearPending: () => void;
  /** Forget the last response status: call when a new request is prepared. */
  resetResponseStatus: () => void;
  /** Wraps the transport fetch to record what the chat POST was answered with. */
  recordResponses: (baseFetch: FetchFn) => FetchFn;
  recover: (
    errorKind: ChatErrorKind,
    hasStreamStarted: boolean
  ) => SendRecoveryDecision;
};

/**
 * Remembers the one composer submission that has no server answer yet, so a
 * failed first send can be taken back. Only `trackSubmission` sets it; it is
 * cleared by the first stream part, by an ok response and when the request
 * finishes, so a regenerate, an edit re-send or a resumed stream (which never
 * call it) can never be undone.
 */
export const useSendRecovery = ({
  input,
  attachments,
  setInput,
  setAttachments,
  hasStreamStartedRef,
}: UseSendRecoveryParams): UseSendRecoveryResult => {
  const pendingRef = useRef<PendingSubmission | null>(null);
  const responseStatusRef = useRef<number | null>(null);
  const composerRef = useRef({ input, attachments });
  composerRef.current = { input, attachments };

  /** Stamps the message with an id and remembers what to restore. */
  const trackSubmission = useCallback(
    (message: OutgoingMessage, wasChatEmpty: boolean): OutgoingMessage => {
      const messageId = message.id || generateUUID();
      pendingRef.current = {
        messageId,
        text: extractMessageText(message.parts),
        attachments: extractAttachments(message.parts),
        wasChatEmpty,
      };
      return { ...message, id: messageId };
    },
    []
  );

  const clearPending = useCallback(() => {
    pendingRef.current = null;
  }, []);

  const resetResponseStatus = useCallback(() => {
    responseStatusRef.current = null;
  }, []);

  const recordResponses = useCallback(
    (baseFetch: FetchFn): FetchFn =>
      async (requestInput, init) => {
        if ((init?.method ?? "GET").toUpperCase() !== "POST") {
          return baseFetch(requestInput, init);
        }
        try {
          const response = await baseFetch(requestInput, init);
          responseStatusRef.current = response.status;
          // An ok response means the server took the turn: a drop from here
          // on is a lost connection, not a send that can be repeated.
          hasStreamStartedRef.current = true;
          pendingRef.current = null;
          return response;
        } catch (error: unknown) {
          responseStatusRef.current = getErrorResponseStatus(error);
          throw error;
        }
      },
    [hasStreamStartedRef]
  );

  /**
   * Restores the composer when the send is taken back and returns the
   * decision; the caller removes the message from the list.
   *
   * Known limit: attachments come back into the composer but do not survive a
   * page reload (only the text draft is kept in sessionStorage).
   */
  const recover = useCallback(
    (
      errorKind: ChatErrorKind,
      hasStreamStarted: boolean
    ): SendRecoveryDecision => {
      const decision = decideSendRecovery({
        errorKind,
        hasStreamStarted,
        responseStatus: responseStatusRef.current,
        pending: pendingRef.current,
        isComposerEmpty: hasEmptyComposer(
          composerRef.current.input,
          composerRef.current.attachments
        ),
      });
      pendingRef.current = null;
      if (decision.shouldUndo) {
        setInput(decision.restore.text);
        setAttachments(decision.restore.attachments);
      }
      return decision;
    },
    [setInput, setAttachments]
  );

  return {
    trackSubmission,
    clearPending,
    resetResponseStatus,
    recordResponses,
    recover,
  };
};
