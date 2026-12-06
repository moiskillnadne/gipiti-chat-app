"use client";

import { useCallback, useRef } from "react";
import type { ReconnectSource } from "@/components/chat-reconnect";
import {
  discardStaleAnswers,
  type ProbeResult,
  probeTurn,
} from "@/components/chat-turn-state";

type UseReconnectProbeParams = {
  chatId: string;
  /** The user message to ask about. */
  anchorIdRef: { current: string | null };
  isMountedRef: { current: boolean };
  getSource: () => ReconnectSource | null;
  /** The server answered (a probe aborted or after unmount says nothing). */
  onResult: (result: ProbeResult) => void;
};

type UseReconnectProbeResult = {
  run: () => void;
  abort: () => void;
  /** The last answer that was passed on. */
  getLastResult: () => ProbeResult;
  /** Answers a regenerate removed: a `finished` of only those is not new. */
  setRemovedAnswers: (answerIds: string[]) => void;
};

/** The probe half of the reconnect: one raw GET at a time, never through `useChat`. */
export const useReconnectProbe = ({
  chatId,
  anchorIdRef,
  isMountedRef,
  getSource,
  onResult,
}: UseReconnectProbeParams): UseReconnectProbeResult => {
  const controllerRef = useRef<AbortController | null>(null);
  const lastResultRef = useRef<ProbeResult>({ kind: "failed" });
  const removedAnswerIdsRef = useRef<string[]>([]);
  const latestRef = useRef({ chatId, getSource, onResult });
  latestRef.current = { chatId, getSource, onResult };

  const run = useCallback(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    const afterMessageId = anchorIdRef.current;
    if (afterMessageId === null) {
      latestRef.current.onResult({ kind: "failed" });
      return;
    }
    probeTurn({
      chatId: latestRef.current.chatId,
      afterMessageId,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted || !isMountedRef.current) {
          return;
        }
        const judged =
          latestRef.current.getSource() === "send_check"
            ? discardStaleAnswers(result, removedAnswerIdsRef.current)
            : result;
        lastResultRef.current = judged;
        latestRef.current.onResult(judged);
      })
      .catch(() => {
        // `probeTurn` never rejects.
      });
  }, [anchorIdRef, isMountedRef]);

  const abort = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  return {
    run,
    abort,
    getLastResult: () => lastResultRef.current,
    setRemovedAnswers: (answerIds) => {
      removedAnswerIdsRef.current = answerIds;
    },
  };
};
