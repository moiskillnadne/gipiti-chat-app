"use client";

import { useEffect, useRef } from "react";

import { reportVoiceRunFinish, type VoiceRun } from "./voice-run";

const TIMER_INTERVAL_MS = 250;

type UseVoiceRunEffectsOptions = {
  isRecording: boolean;
  /** Where the recording began, `performance.now()`. */
  recordingStartedAtMsRef: { current: number };
  /** 0 until the session has answered. */
  maxDurationSeconds: number;
  activeRunRef: { current: VoiceRun | null };
  /** The owner unmounts with a run in progress; called before it is aborted. */
  onUnmount: (run: VoiceRun) => void;
  /** The page is hiding or closing with a run in progress. */
  onPageHide: (run: VoiceRun) => void;
  onElapsedSeconds: (seconds: number) => void;
  /** Called when the recording reaches its limit. */
  onLimitReached: () => void;
};

/** The timer with the recording limit, the page-hide report and the unmount cleanup. */
export const useVoiceRunEffects = ({
  isRecording,
  recordingStartedAtMsRef,
  maxDurationSeconds,
  activeRunRef,
  onUnmount,
  onPageHide,
  onElapsedSeconds,
  onLimitReached,
}: UseVoiceRunEffectsOptions): void => {
  useEffect(() => {
    if (!isRecording) {
      return;
    }
    const intervalId = setInterval(() => {
      const elapsed = Math.floor(
        (performance.now() - recordingStartedAtMsRef.current) / 1000
      );
      onElapsedSeconds(elapsed);
      if (maxDurationSeconds > 0 && elapsed >= maxDurationSeconds) {
        onLimitReached();
      }
    }, TIMER_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [
    isRecording,
    maxDurationSeconds,
    onElapsedSeconds,
    onLimitReached,
    recordingStartedAtMsRef,
  ]);

  const onPageHideRef = useRef(onPageHide);
  onPageHideRef.current = onPageHide;
  // A closing page: the report must outlive it (`keepalive`).
  useEffect(() => {
    const handlePageHide = () => {
      const run = activeRunRef.current;
      if (run) {
        onPageHideRef.current(run);
        reportVoiceRunFinish(run, { isPageHide: true });
      }
    };
    window.addEventListener("pagehide", handlePageHide);

    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [activeRunRef]);

  // Unmount: no recording may outlive the composer. The unwinding run releases
  // the microphone itself (`completeRun`).
  const onUnmountRef = useRef(onUnmount);
  onUnmountRef.current = onUnmount;
  useEffect(
    () => () => {
      const run = activeRunRef.current;
      if (run) {
        onUnmountRef.current(run);
        run.isStopping = true;
        run.isCancelled = true;
        run.abortController.abort();
      }
    },
    [activeRunRef]
  );
};
