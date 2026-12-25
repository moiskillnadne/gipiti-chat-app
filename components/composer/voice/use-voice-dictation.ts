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
import { FALLBACK_MAX_RECORDING_SECONDS } from "./voice-fallback";
import {
  beginVoiceRunFinalization,
  cancelVoiceRun,
  createCurrentRunGuard,
  createVoiceRun,
  isVoiceResultComplete,
  releaseVoiceRun,
  reportVoiceRunFinish,
  setVoiceRunStopReason,
  type VoiceRun,
  type VoiceStopReason,
} from "./voice-run";
import { executeVoiceRun } from "./voice-run-executor";
import {
  createEmptyRunSnapshot,
  logVoiceRun,
  logVoiceRunOnce,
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
 * `idle → starting → recording → finalizing → idle`. When the live stream
 * cannot be used the recording goes on and is transcribed at the end
 * (`isOffline`). Everything is released on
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
  const [isOffline, setIsOffline] = useState(false);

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
        activeRunRef.current = null;
        setPhase("idle");
        cancelVoiceRun(run);
        return;
      }
      setPhase("finalizing");
      beginVoiceRunFinalization(run);
    },
    [setPhase, transcriptRef]
  );

  /** After the stream ended, however it ended. Once per run. */
  const completeRun = useCallback(
    (run: VoiceRun, failure: VoiceDictationError | null) => {
      const text = getVoiceTranscriptText(transcriptRef.current).trim();
      reportVoiceRunFinish(run, { isPageHide: false });
      releaseVoiceRun(run);
      logVoiceRunOnce(run, { failure, text, isCancelRequested: false });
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
          isComplete: isVoiceResultComplete(run, {
            hasFailed: failure !== null,
            transcript: transcriptRef.current,
          }),
        });
      } else if (failure) {
        showFailure(failure);
      } else {
        toast.error(tVoice("errorNothingHeard"));
      }
    },
    [setPhase, showFailure, tVoice, transcriptRef]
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
    setIsOffline(false);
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
      onOffline: ifCurrent(() => {
        setIsOffline(true);
        setMaxDurationSeconds(
          (seconds) => seconds || FALLBACK_MAX_RECORDING_SECONDS
        );
        if (phaseRef.current === "starting") {
          // The microphone has been recording since the click.
          recordingStartedAtMsRef.current = run.startedAtMs;
          setPhase("recording");
        }
      }),
    })
      // An unexpected rejection must still release the microphone.
      .catch((error: unknown) => new VoiceDictationError("stream", error))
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
      logVoiceRunOnce(run, {
        failure: null,
        text,
        isCancelRequested: true,
      });
      // The page may be going away too: report the session with `keepalive`.
      reportVoiceRunFinish(run, { isPageHide: true });
    },
    [transcriptRef]
  );

  const handlePageHide = useCallback(
    (run: VoiceRun) => {
      const text = getVoiceTranscriptText(transcriptRef.current).trim();
      setVoiceRunStopReason(run, "pagehide");
      logVoiceRunOnce(run, {
        failure: null,
        text,
        isCancelRequested: true,
      });
    },
    [transcriptRef]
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
    isOffline: isOffline && phase !== "idle",
    transcript,
    elapsedSeconds,
    remainingSeconds: Math.max(maxDurationSeconds - elapsedSeconds, 0),
    levelsStore,
    start,
    finish,
    cancel,
  };
};
