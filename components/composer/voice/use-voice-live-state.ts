"use client";

import { useCallback, useRef, useState } from "react";

import {
  EMPTY_VOICE_TRANSCRIPT,
  reduceVoiceTranscript,
  type VoiceTranscript,
  type VoiceTranscriptEvent,
} from "./voice-transcript";

/** The level bars shown in the recording bar. */
export const VOICE_LEVEL_BAR_COUNT = 40;

const EMPTY_LEVELS: number[] = new Array(VOICE_LEVEL_BAR_COUNT).fill(0);

/** RMS of speech is small; the square root spreads it over the bar height. */
const toDisplayLevel = (rms: number): number =>
  Math.min(1, Math.sqrt(rms) * 1.6);

type VoiceLiveState = {
  transcript: VoiceTranscript;
  /** The same transcript for async code that must not see a stale render. */
  transcriptRef: { current: VoiceTranscript };
  /** Recent input levels, 0..1, oldest first. */
  levels: number[];
  applyTranscriptEvent: (event: VoiceTranscriptEvent) => void;
  pushLevel: (rms: number) => void;
  reset: () => void;
};

/** What the recording bar and the textarea show while dictating. */
export const useVoiceLiveState = (): VoiceLiveState => {
  const [transcript, setTranscript] = useState<VoiceTranscript>(
    EMPTY_VOICE_TRANSCRIPT
  );
  const [levels, setLevels] = useState<number[]>(EMPTY_LEVELS);
  const transcriptRef = useRef<VoiceTranscript>(EMPTY_VOICE_TRANSCRIPT);

  const applyTranscriptEvent = useCallback((event: VoiceTranscriptEvent) => {
    transcriptRef.current = reduceVoiceTranscript(transcriptRef.current, event);
    setTranscript(transcriptRef.current);
  }, []);

  const pushLevel = useCallback((rms: number) => {
    setLevels((current) => [...current.slice(1), toDisplayLevel(rms)]);
  }, []);

  const reset = useCallback(() => {
    transcriptRef.current = EMPTY_VOICE_TRANSCRIPT;
    setTranscript(EMPTY_VOICE_TRANSCRIPT);
    setLevels(EMPTY_LEVELS);
  }, []);

  return {
    transcript,
    transcriptRef,
    levels,
    applyTranscriptEvent,
    pushLevel,
    reset,
  };
};
