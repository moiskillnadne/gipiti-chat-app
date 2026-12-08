"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { DataUIPart } from "ai";
import { useCallback, useRef } from "react";
import type { ChatErrorKind } from "@/components/chat-error-view";
import {
  describeTurnEnd,
  evaluateReplay,
  NO_TURN_END_MARKS,
  type ReplayOutcome,
  type ReplayVerdict,
} from "@/components/chat-reconnect";
import {
  pickRicherTail,
  restoreDroppedTail,
  splitTurnTail,
} from "@/components/chat-reconnect-messages";
import { markLastAssistantStopped } from "@/lib/messages/interrupted";
import type { ChatMessage, CustomUIDataTypes } from "@/lib/types";

type UseReconnectReplayParams = {
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  resumeStream: UseChatHelpers<ChatMessage>["resumeStream"];
  /** Read by the transport when it builds the reconnect request. */
  afterMessageIdRef: { current: string | null };
  hasStreamStartedRef: { current: boolean };
};

type FinishInfo = {
  isAbort: boolean;
  finishReason: string | undefined;
  message: ChatMessage;
};

type NothingDropped = { anchorId: string | null; tail: ChatMessage[] };

const nothingDropped = (): NothingDropped => ({ anchorId: null, tail: [] });

const newOutcome = (): ReplayOutcome => ({
  errorKind: null,
  isAbort: false,
  finishReason: undefined,
  turnEnd: NO_TURN_END_MARKS,
  sawTurnState: false,
});

type UseReconnectReplayResult = {
  /** Drops the partial answer, resumes into the live replay, and says how it ended. */
  runReplay: (anchorId: string | null) => Promise<ReplayVerdict>;
  /** The replay was not the answer: put back the answer that was dropped. */
  putBackDroppedAnswer: (isStopped: boolean) => void;
  forgetDroppedAnswer: () => void;
  /** The resumed read of a replay is the active request. */
  isReplayActive: () => boolean;
  /** The promise of the resumed read (to wait for before a new request). */
  getResumePromise: () => Promise<unknown> | null;
  noteError: (errorKind: ChatErrorKind) => void;
  noteFinish: (info: FinishInfo) => boolean;
  handleData: (part: DataUIPart<CustomUIDataTypes>) => boolean;
};

/**
 * The replay half of the reconnect: the one request that goes through
 * `useChat`. A replay is applied on top of the screen, so the partial answer
 * of the turn is taken off first (and kept, to be put back if the replay does
 * not end in the answer).
 */
export const useReconnectReplay = ({
  setMessages,
  resumeStream,
  afterMessageIdRef,
  hasStreamStartedRef,
}: UseReconnectReplayParams): UseReconnectReplayResult => {
  const outcomeRef = useRef<ReplayOutcome | null>(null);
  const resumePromiseRef = useRef<Promise<unknown> | null>(null);
  const droppedRef = useRef<NothingDropped>(nothingDropped());

  const runReplay = useCallback(
    async (anchorId: string | null): Promise<ReplayVerdict> => {
      const outcome = newOutcome();
      outcomeRef.current = outcome;
      setMessages((previous) => {
        const { kept, tail } = splitTurnTail(previous);
        // A replay cut after one chunk must not cost the original answer.
        droppedRef.current = pickRicherTail(droppedRef.current, {
          anchorId,
          tail,
        });
        return tail.length === 0 ? previous : kept;
      });
      afterMessageIdRef.current = anchorId;
      hasStreamStartedRef.current = false;
      const resumed = resumeStream();
      resumePromiseRef.current = resumed;
      try {
        await resumed;
      } catch {
        outcome.errorKind ??= "unknown";
      }
      outcomeRef.current = null;
      afterMessageIdRef.current = null;
      return evaluateReplay(outcome);
    },
    [afterMessageIdRef, hasStreamStartedRef, resumeStream, setMessages]
  );

  const putBackDroppedAnswer = useCallback(
    (isStopped: boolean) => {
      const { anchorId, tail } = droppedRef.current;
      droppedRef.current = nothingDropped();
      setMessages((previous) => {
        const restored = restoreDroppedTail(previous, tail, anchorId);
        return isStopped ? markLastAssistantStopped(restored) : restored;
      });
    },
    [setMessages]
  );

  const forgetDroppedAnswer = useCallback(() => {
    droppedRef.current = nothingDropped();
  }, []);

  const handleData = useCallback(
    (part: DataUIPart<CustomUIDataTypes>): boolean => {
      if (
        part.type === "data-keepalive" ||
        part.type === "data-appendMessage"
      ) {
        return true;
      }
      if (part.type === "data-resumeState") {
        // The stream ended before we resumed: the loop asks again.
        if (outcomeRef.current) {
          outcomeRef.current.sawTurnState = true;
        }
        return true;
      }
      return false;
    },
    []
  );

  const noteFinish = useCallback(
    ({ isAbort, finishReason, message }: FinishInfo): boolean => {
      const outcome = outcomeRef.current;
      if (!outcome) {
        return false;
      }
      outcome.isAbort = isAbort;
      outcome.finishReason = finishReason;
      outcome.turnEnd = describeTurnEnd(message);
      return true;
    },
    []
  );

  const noteError = useCallback((errorKind: ChatErrorKind) => {
    if (outcomeRef.current) {
      outcomeRef.current.errorKind = errorKind;
    }
  }, []);

  return {
    runReplay,
    putBackDroppedAnswer,
    forgetDroppedAnswer,
    isReplayActive: () => outcomeRef.current !== null,
    getResumePromise: () => resumePromiseRef.current,
    noteError,
    noteFinish,
    handleData,
  };
};
