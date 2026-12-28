"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { DataUIPart } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatErrorKind } from "@/components/chat-error-view";
import type { LoopOutcome, ReconnectSource } from "@/components/chat-reconnect";
import {
  INITIAL_LOOP_STATE,
  type LoopEffect,
  type LoopEvent,
  type LoopState,
  transition,
} from "@/components/chat-reconnect-machine";
import {
  getTurnAnchorId,
  mergeAppendedMessages,
  splitTurnTail,
} from "@/components/chat-reconnect-messages";
import { useReconnectProbe } from "@/components/use-reconnect-probe";
import { useReconnectReplay } from "@/components/use-reconnect-replay";
import { RECONNECT_DEADLINE_MS } from "@/lib/chat/turn-time-limit";
import type { ChatMessage, CustomUIDataTypes } from "@/lib/types";

const ignoreEvent = (_event: LoopEvent): void => {
  // The loop is not wired yet: nothing to do.
};
const ignoreRejection = (): void => {
  // The promise is only awaited to know the request is over.
};

/** What the other chat hooks need from the reconnect (they are built first). */
export type ReconnectBridge = {
  start: (source: ReconnectSource, options?: StartOptions) => void;
  /** The resumed read of a live replay is the active request. */
  isReplayActive: () => boolean;
  isLoopActive: () => boolean;
  noteReplayError: (errorKind: ChatErrorKind) => void;
};

/** What a loop needs to know about the request it is about. */
type StartOptions = {
  /** The exact user message to ask about (default: the last one in the list). */
  anchorId?: string | null;
  /** When the failed request began (default: now). */
  startedAtMs?: number;
};

type UseChatReconnectParams = {
  chatId: string;
  messages: ChatMessage[];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  resumeStream: UseChatHelpers<ChatMessage>["resumeStream"];
  /** Read by the transport when it builds the reconnect request. */
  afterMessageIdRef: { current: string | null };
  hasStreamStartedRef: { current: boolean };
  /** Breaks the resumed read (only called while it is the active request). */
  abortRead: () => void;
  /** Answers that arrived as stored messages: apply what a live stream would. */
  onAnswerMessages: (messages: ChatMessage[]) => void;
  /** The loop ended, one way or another. */
  onSettled: (outcome: LoopOutcome, source: ReconnectSource) => void;
};

export type UseChatReconnectResult = {
  /** Which loop runs now (the composer is busy, a status line shows). */
  activeSource: ReconnectSource | null;
  bridge: ReconnectBridge;
  /** Handles the turn-state and keep-alive parts; true when it consumed one. */
  handleData: (part: DataUIPart<CustomUIDataTypes>) => boolean;
  /** A request ended; true when it was the resumed read of a replay. */
  noteFinish: (info: {
    isAbort: boolean;
    finishReason: string | undefined;
    message: ChatMessage;
  }) => boolean;
  /** Cancels before a new request starts and waits until nothing is in flight. */
  cancelAndSettle: () => Promise<void>;
  /**
   * Stop: ends the loop and puts back what was dropped, marked as stopped.
   * `isTurnKnown`: the server can be told which turn to stop.
   */
  stopReconnect: (isTurnKnown: boolean) => void;
  /** The assistant answers a regenerate removed: not the answer to wait for. */
  noteRemovedAnswers: (answerIds: string[], questionId?: string) => void;
};

/**
 * Runs the reconnect loop of `chat-reconnect-machine`: asks the server about a
 * turn (a probe that never touches `useChat`) and only when the answer is a
 * live replay drops the partial answer and resumes into it. Every timer, probe
 * and read ends with the loop; nothing acts after unmount.
 */
export const useChatReconnect = (
  params: UseChatReconnectParams
): UseChatReconnectResult => {
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const replay = useReconnectReplay(params);
  const replayRef = useRef(replay);
  replayRef.current = replay;

  const [activeSource, setActiveSource] = useState<ReconnectSource | null>(
    null
  );
  const isMountedRef = useRef(true);
  const stateRef = useRef<LoopState>(INITIAL_LOOP_STATE);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadlineRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopListeningRef = useRef<(() => void) | null>(null);
  const anchorIdRef = useRef<string | null>(null);
  const probe = useReconnectProbe({
    chatId: params.chatId,
    anchorIdRef,
    isMountedRef,
    getSource: () => stateRef.current.source,
    onResult: (result) =>
      dispatchRef.current({ type: "probe_result", result, nowMs: Date.now() }),
  });
  const probeRef = useRef(probe);
  probeRef.current = probe;
  const dispatchRef = useRef<(event: LoopEvent) => void>(ignoreEvent);

  const clearWaits = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    stopListeningRef.current?.();
    stopListeningRef.current = null;
  }, []);

  const runReplay = useCallback(async () => {
    const verdict = await replayRef.current.runReplay(anchorIdRef.current);
    // A loop that ended meanwhile (Stop, cancel) ignores the late verdict.
    if (isMountedRef.current) {
      dispatchRef.current({ type: "replay_ended", verdict });
    }
  }, []);

  const finishLoop = useCallback(
    (outcome: LoopOutcome, source: ReconnectSource) => {
      clearWaits();
      if (deadlineRef.current) {
        clearTimeout(deadlineRef.current);
        deadlineRef.current = null;
      }
      const { setMessages, onAnswerMessages, onSettled } = paramsRef.current;
      if (outcome === "answered_finished") {
        const lastProbe = probeRef.current.getLastResult();
        const answers = lastProbe.kind === "state" ? lastProbe.appended : [];
        // The partial answer was never touched: the saved one replaces it.
        setMessages((previous) =>
          mergeAppendedMessages(splitTurnTail(previous).kept, answers)
        );
        onAnswerMessages(answers);
      }
      if (outcome === "answered_replay" || outcome === "answered_finished") {
        replayRef.current.forgetDroppedAnswer();
      } else {
        replayRef.current.putBackDroppedAnswer(outcome === "stopped");
      }
      if (isMountedRef.current) {
        setActiveSource(null);
      }
      onSettled(outcome, source);
    },
    [clearWaits]
  );

  const runEffect = useCallback(
    (effect: LoopEffect) => {
      switch (effect.type) {
        case "arm_deadline":
          deadlineRef.current = setTimeout(
            () => dispatchRef.current({ type: "deadline" }),
            RECONNECT_DEADLINE_MS
          );
          break;
        case "wait":
          clearWaits();
          timerRef.current = setTimeout(
            () =>
              dispatchRef.current({
                type: "wait_elapsed",
                isOnline: navigator.onLine,
              }),
            effect.ms
          );
          break;
        case "wait_online": {
          const onOnline = () => dispatchRef.current({ type: "online" });
          window.addEventListener("online", onOnline, { once: true });
          stopListeningRef.current = () =>
            window.removeEventListener("online", onOnline);
          break;
        }
        case "probe":
          probeRef.current.run();
          break;
        case "replay":
          runReplay().catch(() => {
            // `runReplay` handles its own failures.
          });
          break;
        case "abort":
          clearWaits();
          probeRef.current.abort();
          if (effect.replay) {
            paramsRef.current.abortRead();
          }
          break;
        case "finish":
          finishLoop(effect.outcome, effect.source);
          break;
        default:
          break;
      }
    },
    [clearWaits, finishLoop, runReplay]
  );

  const dispatch = useCallback(
    (event: LoopEvent) => {
      const step = transition(stateRef.current, event);
      stateRef.current = step.state;
      if (event.type === "start" && step.state.phase === "waiting") {
        setActiveSource(step.state.source);
      }
      for (const effect of step.effects) {
        runEffect(effect);
      }
    },
    [runEffect]
  );
  dispatchRef.current = dispatch;

  const start = useCallback(
    (source: ReconnectSource, options: StartOptions = {}) => {
      anchorIdRef.current =
        options.anchorId ?? getTurnAnchorId(paramsRef.current.messages);
      dispatch({
        type: "start",
        source,
        startedAtMs: options.startedAtMs ?? Date.now(),
        hasAnchor: anchorIdRef.current !== null,
      });
    },
    [dispatch]
  );

  const stopReconnect = useCallback(
    (isTurnKnown: boolean) => dispatch({ type: "stop", isTurnKnown }),
    [dispatch]
  );

  const noteRemovedAnswers = useCallback(
    (answerIds: string[], questionId?: string) => {
      probeRef.current.addRemovedAnswers(answerIds, questionId);
    },
    []
  );

  const cancelAndSettle = useCallback(async (): Promise<void> => {
    dispatch({ type: "cancel" });
    // The resumed read, if it was the active request, ends before the caller
    // starts its own: `useChat.stop()` must never hit the new request.
    await replayRef.current.getResumePromise()?.catch(ignoreRejection);
  }, [dispatch]);

  const bridge = useRef<ReconnectBridge>({
    start,
    isReplayActive: () => replayRef.current.isReplayActive(),
    isLoopActive: () =>
      stateRef.current.phase !== "idle" && stateRef.current.phase !== "done",
    noteReplayError: (errorKind) => replayRef.current.noteError(errorKind),
  }).current;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      dispatchRef.current({ type: "unmount" });
    };
  }, []);

  return {
    activeSource,
    bridge,
    handleData: replay.handleData,
    noteFinish: replay.noteFinish,
    cancelAndSettle,
    stopReconnect,
    noteRemovedAnswers,
  };
};
