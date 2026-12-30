import type { UseChatHelpers } from "@ai-sdk/react";
import { useCallback, useRef, useState } from "react";

import {
  type ChatErrorPresentation,
  decideErrorPresentation,
} from "@/components/chat-error-presentation";
import type { InlineChatError } from "@/components/chat-error-row";
import {
  type ChatErrorKind,
  type ChatErrorView,
  describeChatError,
  resolveChatErrorText,
} from "@/components/chat-error-view";
import {
  decideReconnect,
  NO_TURN_END_MARKS,
} from "@/components/chat-reconnect";
import type { SendRecoveryDecision } from "@/components/chat-send-recovery";
import { toast } from "@/components/toast";
import type { ReconnectBridge } from "@/components/use-chat-reconnect";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";

/** What the error handler needs from `useChat`, which is created after it. */
export type ChatErrorControls = {
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  messageCount: number;
  /** Role of the last message in the list. */
  lastMessageRole: string | undefined;
};

type UseChatErrorsParams = {
  chatId: string;
  hasStreamStartedRef: { current: boolean };
  controlsRef: { current: ChatErrorControls | null };
  /** Reconnects to a lost turn and judges errors of the resumed read. */
  reconnectRef: { current: ReconnectBridge | null };
  /** Whether the server must be asked before a failed request is judged. */
  shouldCheckServer: (
    errorKind: ChatErrorKind,
    hasStreamStarted: boolean,
    lastMessageRole: string | undefined
  ) => boolean;
  /** When the failed request began (ms). */
  getRequestStartedAt: () => number;
  /** The message of the send that has no answer yet. */
  getPendingMessageId: () => string | null;
  /** Keeps that send while the server is asked about it. */
  holdPending: () => void;
  releasePending: (messageId: string) => void;
  /** Takes back a failed send when the server provably did not save it. */
  recover: (
    errorKind: ChatErrorKind,
    hasStreamStarted: boolean,
    serverCheck?: "not_stored" | "server_has_it"
  ) => SendRecoveryDecision;
  /** A failed send was taken back; `isChatEmptyAgain`: no messages are left. */
  onSendUndone: (isChatEmptyAgain: boolean) => void;
  onQuotaExceeded: (offer: Pick<ChatErrorView, "isEmailBonusOffered">) => void;
};

type UseChatErrorsResult = {
  handleError: (error: unknown) => void;
  inlineError: InlineChatError | null;
  clearInlineError: () => void;
  /** Puts a row under the last message (used when a loop ends without an answer). */
  showInlineError: (error: InlineChatError) => void;
  /**
   * The check of a failed send ended: `isNotStored` takes the send back (or
   * shows the retryable error); anything else lets go of it.
   */
  settleSendCheck: (isNotStored: boolean) => void;
};

/** The failed request a check is about. */
type HeldFailure = { view: ChatErrorView; pendingMessageId: string | null };

/**
 * The one place a failed chat request is turned into what the user sees:
 * a row in the transcript, a toast, the quota dialog or nothing.
 *
 * Two kinds of failure are not shown at once: a dropped connection after the
 * server took the turn (the client reconnects; a row comes only if that ends
 * without an answer) and a request that got no response (the server is asked
 * whether it took the turn; only "not stored" is shown as a failure).
 */
export const useChatErrors = ({
  chatId,
  hasStreamStartedRef,
  controlsRef,
  reconnectRef,
  shouldCheckServer,
  getRequestStartedAt,
  getPendingMessageId,
  holdPending,
  releasePending,
  recover,
  onSendUndone,
  onQuotaExceeded,
}: UseChatErrorsParams): UseChatErrorsResult => {
  const tErrors = useTranslations("errors");
  const [inlineError, setInlineError] = useState<InlineChatError | null>(null);
  const heldFailureRef = useRef<HeldFailure | null>(null);

  const clearInlineError = useCallback(() => setInlineError(null), []);

  /** Shows a failed request as an error: take it back, then row, toast or dialog. */
  const presentFailure = useCallback(
    (
      view: ChatErrorView,
      hasStreamStarted: boolean,
      serverCheck?: "not_stored" | "server_has_it"
    ) => {
      const controls = controlsRef.current;
      const recovery = recover(view.kind, hasStreamStarted, serverCheck);
      if (recovery.shouldUndo) {
        controls?.setMessages((previous) =>
          previous.filter((message) => message.id !== recovery.messageId)
        );
        onSendUndone(recovery.isChatEmptyAgain);
      }

      const presentation: ChatErrorPresentation = decideErrorPresentation({
        kind: view.kind,
        wasSendUndone: recovery.shouldUndo,
        hasMessages: (controls?.messageCount ?? 0) > 0,
      });
      const text = resolveChatErrorText(view, tErrors);

      if (presentation === "dialog") {
        onQuotaExceeded({ isEmailBonusOffered: view.isEmailBonusOffered });
      } else if (presentation === "inline") {
        setInlineError({ text, isRetryable: view.isRetryable });
      } else {
        toast({ type: "error", description: text });
      }
    },
    [controlsRef, onQuotaExceeded, onSendUndone, recover, tErrors]
  );

  const settleSendCheck = useCallback(
    (isNotStored: boolean) => {
      const held = heldFailureRef.current;
      heldFailureRef.current = null;
      if (!held) {
        return;
      }
      if (isNotStored) {
        presentFailure(held.view, false, "not_stored");
      } else if (held.pendingMessageId) {
        releasePending(held.pendingMessageId);
      }
    },
    [presentFailure, releasePending]
  );

  const handleError = useCallback(
    (error: unknown) => {
      const controls = controlsRef.current;
      const hasStreamStarted = hasStreamStartedRef.current;
      const view = describeChatError(error, { hasStreamStarted });
      const reconnect = reconnectRef.current;

      // An error of the resumed read is no send failure: the loop counts it.
      // Only a stream `error` chunk (the turn failed on the server) is shown,
      // as for any failed turn.
      if (reconnect?.isReplayActive()) {
        reconnect.noteReplayError(view.kind);
        if (view.kind !== "stream") {
          clientLog.error("chat_reconnect_error", {
            chatId,
            ...view.logContext,
          });
          return;
        }
      }

      clientLog.error("chat_error", { chatId, ...view.logContext });

      const isLostTurn = decideReconnect({
        errorKind: view.kind,
        isAbort: false,
        finishReason: undefined,
        turnEnd: NO_TURN_END_MARKS,
      });
      if (isLostTurn && reconnect && !reconnect.isLoopActive()) {
        reconnect.start("lost_turn");
        return;
      }

      if (
        reconnect &&
        !reconnect.isLoopActive() &&
        shouldCheckServer(
          view.kind,
          hasStreamStarted,
          controls?.lastMessageRole
        )
      ) {
        // No response at all: the server may have the turn. Ask it, again and
        // again, before saying anything.
        heldFailureRef.current = {
          view,
          pendingMessageId: getPendingMessageId(),
        };
        holdPending();
        reconnect.start("send_check", {
          // The exact message, not whatever the rendered list ends with.
          anchorId: getPendingMessageId(),
          startedAtMs: getRequestStartedAt(),
        });
        return;
      }
      presentFailure(view, hasStreamStarted);
    },
    [
      chatId,
      controlsRef,
      getPendingMessageId,
      getRequestStartedAt,
      hasStreamStartedRef,
      holdPending,
      presentFailure,
      reconnectRef,
      shouldCheckServer,
    ]
  );

  return {
    handleError,
    inlineError,
    clearInlineError,
    showInlineError: setInlineError,
    settleSendCheck,
  };
};
