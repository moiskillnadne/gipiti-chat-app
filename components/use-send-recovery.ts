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
  shouldAskServer,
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
  /**
   * Keeps the pending send through `clearPending` while the server is asked
   * about it (the request's `onFinish` clears it right after its `onError`).
   */
  holdPending: () => void;
  /** Lets go of the held send of this message without taking it back. */
  releasePending: (messageId: string) => void;
  /** Forget the last response status: call when a new request is prepared. */
  resetResponseStatus: () => void;
  /** Wraps the transport fetch to record what the chat POST was answered with. */
  recordResponses: (baseFetch: FetchFn) => FetchFn;
  /** Whether the server must be asked before this failed send is taken back. */
  shouldCheckServer: (
    errorKind: ChatErrorKind,
    hasStreamStarted: boolean,
    lastMessageRole: string | undefined
  ) => boolean;
  /** When the last chat POST began (ms): `not_stored` is no proof right after it. */
  getRequestStartedAt: () => number;
  /** The id of the message of the send that has no answer yet, if any. */
  getPendingMessageId: () => string | null;
  recover: (
    errorKind: ChatErrorKind,
    hasStreamStarted: boolean,
    serverCheck?: "not_stored" | "server_has_it"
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
  const requestStartedAtRef = useRef(0);
  const heldMessageIdRef = useRef<string | null>(null);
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
    if (
      heldMessageIdRef.current !== null &&
      pendingRef.current?.messageId === heldMessageIdRef.current
    ) {
      return;
    }
    pendingRef.current = null;
  }, []);

  const holdPending = useCallback(() => {
    heldMessageIdRef.current = pendingRef.current?.messageId ?? null;
  }, []);

  const releasePending = useCallback((messageId: string) => {
    if (heldMessageIdRef.current === messageId) {
      heldMessageIdRef.current = null;
    }
    if (pendingRef.current?.messageId === messageId) {
      pendingRef.current = null;
    }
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
        requestStartedAtRef.current = Date.now();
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

  const buildDecisionInput = useCallback(
    (errorKind: ChatErrorKind, hasStreamStarted: boolean) => ({
      errorKind,
      hasStreamStarted,
      responseStatus: responseStatusRef.current,
      pending: pendingRef.current,
      isComposerEmpty: hasEmptyComposer(
        composerRef.current.input,
        composerRef.current.attachments
      ),
    }),
    []
  );

  const shouldCheckServer = useCallback(
    (
      errorKind: ChatErrorKind,
      hasStreamStarted: boolean,
      lastMessageRole: string | undefined
    ): boolean =>
      shouldAskServer({
        errorKind,
        hasStreamStarted,
        responseStatus: responseStatusRef.current,
        lastMessageRole,
      }),
    []
  );

  const getRequestStartedAt = useCallback(
    (): number => requestStartedAtRef.current,
    []
  );

  const getPendingMessageId = useCallback(
    (): string | null => pendingRef.current?.messageId ?? null,
    []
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
      hasStreamStarted: boolean,
      serverCheck?: "not_stored" | "server_has_it"
    ): SendRecoveryDecision => {
      const decision = decideSendRecovery({
        ...buildDecisionInput(errorKind, hasStreamStarted),
        serverCheck,
      });
      pendingRef.current = null;
      heldMessageIdRef.current = null;
      if (decision.shouldUndo) {
        setInput(decision.restore.text);
        setAttachments(decision.restore.attachments);
      }
      return decision;
    },
    [buildDecisionInput, setInput, setAttachments]
  );

  return {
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
  };
};
