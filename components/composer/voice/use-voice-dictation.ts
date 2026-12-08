"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { useTranslations } from "@/lib/i18n/translate";
import { useVoiceFailureToast } from "./use-voice-failure-toast";
import { useVoiceLiveState } from "./use-voice-live-state";
import { useVoiceRunEffects } from "./use-voice-run-effects";
import { isVoiceDictationSupported } from "./use-voice-support";
import { logVoiceError, VoiceDictationError } from "./voice-dictation-error";
import type { VoiceDictation, VoicePhase } from "./voice-dictation-types";
import {
  beginVoiceRunFinalization,
  createCurrentRunGuard,
  createVoiceRun,
  releaseVoiceRun,
  reportVoiceRunFinish,
  setVoiceRunStopReason,
  type VoiceRun,
  type VoiceStopReason,
} from "./voice-run";
import { executeVoiceRun } from "./voice-run-executor";
import {
  createEmptyRunSnapshot,
  decideVoiceRunOutcome,
  logVoiceRun,
} from "./voice-run-telemetry";
import { getVoiceTranscriptText } from "./voice-transcript";

type UseVoiceDictationOptions = {
  /**
   * The recognised text of a finished dictation (never empty). `isComplete` is
   * false when the stream failed or the final text timed out: the text may be
   * cut off.
   */
  onResult: (text: string, options: { isComplete: boolean }) => void;
  /**
   * The owner unmounted mid-dictation with this text (never empty): there is no
   * UI left to show it, so the caller must save it somewhere.
   */
  onAbandon: (text: string) => void;
};

/**
 * Live dictation: microphone → gateway speech-to-text → transcript, in phases
 * `idle → starting → recording → finalizing → idle`. Everything is released on
 * every way out (finish, cancel, error, unmount, page hide). The caller
 * decides what to do with the text.
 */
export const useVoiceDictation = ({
  onResult,
  onAbandon,
}: UseVoiceDictationOptions): VoiceDictation => {
  const tVoice = useTranslations("chat.input.voice");
  const showFailure = useVoiceFailureToast();
  const [phase, setPhaseState] = useState<VoicePhase>("idle");
  const {
    transcript,
    transcriptRef,
    levelsStore,
    applyTranscriptEvent,
    pushLevel,
    reset: resetLiveState,
  } = useVoiceLiveState();
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [maxDurationSeconds, setMaxDurationSeconds] = useState(0);

  const phaseRef = useRef<VoicePhase>("idle");
  const activeRunRef = useRef<VoiceRun | null>(null);
  const recordingStartedAtMsRef = useRef(0);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const onAbandonRef = useRef(onAbandon);
  onAbandonRef.current = onAbandon;

  const setPhase = useCallback((nextPhase: VoicePhase) => {
    phaseRef.current = nextPhase;
    setPhaseState(nextPhase);
  }, []);

  /** Stops the microphone; the run unwinds on its own and calls `completeRun`. */
  const requestStop = useCallback(
    (
      run: VoiceRun,
      {
        isCancel,
        reason = "user",
      }: { isCancel: boolean; reason?: VoiceStopReason }
    ) => {
      if (run.isStopping && !isCancel) {
        return;
      }
      run.isStopping = true;
      setVoiceRunStopReason(run, reason);
      if (isCancel) {
        run.hadTextAtStop =
          getVoiceTranscriptText(transcriptRef.current).trim().length > 0;
        // The UI is free at once; the run keeps cleaning up in the background.
        run.isCancelled = true;
        activeRunRef.current = null;
        setPhase("idle");
        run.abortController.abort();
        return;
      }
      setPhase("finalizing");
      beginVoiceRunFinalization(run);
    },
    [setPhase, transcriptRef]
  );

  /** Logs the run's one summary event; later calls for the same run do nothing. */
  const logRunOnce = useCallback(
    (
      run: VoiceRun,
      failure: VoiceDictationError | null,
      text: string,
      isCancelRequested: boolean
    ) => {
      if (run.hasLogged) {
        return;
      }
      run.hasLogged = true;
      // A cancelled run's `text` may belong to the next run: use the snapshot.
      const hadText = run.hadTextAtStop ?? text.length > 0;
      const outcome = decideVoiceRunOutcome({
        failure,
        isCancelled: run.isCancelled || isCancelRequested,
        hadText,
      });
      logVoiceRun(run, { failure, outcome, hadText });
    },
    []
  );

  /** After the stream ended, however it ended. Once per run. */
  const completeRun = useCallback(
    (run: VoiceRun, failure: VoiceDictationError | null) => {
      const text = getVoiceTranscriptText(transcriptRef.current).trim();
      reportVoiceRunFinish(run, { isPageHide: false });
      releaseVoiceRun(run);
      logRunOnce(run, failure, text, false);
      if (activeRunRef.current !== run) {
        return; // cancelled, or the composer is gone
      }
      activeRunRef.current = null;
      setPhase("idle");
      if (run.isCancelled) {
        return; // the composer unmounted
      }
      if (text.length > 0) {
        // Whatever was recognised before an error is still the user's words.
        onResultRef.current(text, {
          // A grey tail with no final means the text may be cut off.
          isComplete:
            failure === null &&
            !run.didFinalizeTimeOut &&
            transcriptRef.current.interim === "",
        });
      } else if (failure) {
        showFailure(failure);
      } else {
        toast.error(tVoice("errorNothingHeard"));
      }
    },
    [logRunOnce, setPhase, showFailure, tVoice, transcriptRef]
  );

  const start = useCallback(() => {
    if (activeRunRef.current || !isVoiceDictationSupported()) {
      return;
    }
    let audioContext: AudioContext;
    try {
      // Created here, inside the click: iOS lets audio start only from a gesture.
      audioContext = new AudioContext();
    } catch (error) {
      const failure = new VoiceDictationError("microphone", error);
      // No run exists yet: log with an empty snapshot.
      logVoiceRun(createEmptyRunSnapshot(), {
        failure,
        outcome: "failed",
        hadText: false,
      });
      showFailure(failure);
      return;
    }
    const run = createVoiceRun(audioContext);
    activeRunRef.current = run;
    resetLiveState();
    setElapsedSeconds(0);
    setMaxDurationSeconds(0);
    setPhase("starting");

    const ifCurrent = createCurrentRunGuard(() => activeRunRef.current, run);

    executeVoiceRun(run, {
      onLevel: ifCurrent(pushLevel),
      onCaptureEnded: ifCurrent(() =>
        requestStop(run, {
          isCancel: phaseRef.current === "starting",
          reason: "device",
        })
      ),
      onSessionStarted: ifCurrent((session) =>
        setMaxDurationSeconds(session.maxDurationSeconds)
      ),
      onStreamOpened: ifCurrent(() => {
        if (phaseRef.current === "starting") {
          recordingStartedAtMsRef.current = performance.now();
          setPhase("recording");
        }
      }),
      onTranscriptEvent: ifCurrent(applyTranscriptEvent),
    })
      .then((failure) => completeRun(run, failure))
      .catch((error: unknown) => {
        logVoiceError("Voice: finishing the run failed", error);
      });
  }, [
    applyTranscriptEvent,
    completeRun,
    pushLevel,
    requestStop,
    resetLiveState,
    setPhase,
    showFailure,
  ]);

  const finish = useCallback(() => {
    const run = activeRunRef.current;
    if (run && phaseRef.current === "recording") {
      requestStop(run, { isCancel: false });
    }
  }, [requestStop]);

  const cancel = useCallback(() => {
    const run = activeRunRef.current;
    if (run) {
      requestStop(run, { isCancel: true });
    }
  }, [requestStop]);

  const handleUnmount = useCallback(
    (run: VoiceRun) => {
      const text = getVoiceTranscriptText(transcriptRef.current).trim();
      if (text.length > 0) {
        onAbandonRef.current(text);
      }
      setVoiceRunStopReason(run, "user");
      run.hadTextAtStop = text.length > 0;
      logRunOnce(run, null, text, true);
      // The page may be going away too: report the session with `keepalive`.
      reportVoiceRunFinish(run, { isPageHide: true });
    },
    [logRunOnce, transcriptRef]
  );

  const handlePageHide = useCallback(
    (run: VoiceRun) => {
      const text = getVoiceTranscriptText(transcriptRef.current).trim();
      setVoiceRunStopReason(run, "pagehide");
      logRunOnce(run, null, text, true);
    },
    [logRunOnce, transcriptRef]
  );

  const handleLimitReached = useCallback(() => {
    const run = activeRunRef.current;
    if (run) {
      setVoiceRunStopReason(run, "limit");
    }
    finish();
  }, [finish]);

  useVoiceRunEffects({
    isRecording: phase === "recording",
    recordingStartedAtMsRef,
    maxDurationSeconds,
    activeRunRef,
    onUnmount: handleUnmount,
    onPageHide: handlePageHide,
    onElapsedSeconds: setElapsedSeconds,
    onLimitReached: handleLimitReached,
  });

  return {
    phase,
    transcript,
    elapsedSeconds,
    remainingSeconds: Math.max(maxDurationSeconds - elapsedSeconds, 0),
    levelsStore,
    start,
    finish,
    cancel,
  };
};
