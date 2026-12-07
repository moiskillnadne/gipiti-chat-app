"use client";

import { useCallback, useRef, useState } from "react";

import {
  createVoiceLevelsStore,
  type VoiceLevelsStore,
} from "./voice-levels-store";
import {
  EMPTY_VOICE_TRANSCRIPT,
  reduceVoiceTranscript,
  type VoiceTranscript,
  type VoiceTranscriptEvent,
} from "./voice-transcript";

type VoiceLiveState = {
  transcript: VoiceTranscript;
  /** The same transcript for async code that must not see a stale render. */
  transcriptRef: { current: VoiceTranscript };
  /** Recent input levels, outside React state: only the bars subscribe. */
  levelsStore: VoiceLevelsStore;
  applyTranscriptEvent: (event: VoiceTranscriptEvent) => void;
  pushLevel: (rms: number) => void;
  reset: () => void;
};

/** What the recording bar and the textarea show while dictating. */
export const useVoiceLiveState = (): VoiceLiveState => {
  const [transcript, setTranscript] = useState<VoiceTranscript>(
    EMPTY_VOICE_TRANSCRIPT
  );
  const [levelsStore] = useState<VoiceLevelsStore>(createVoiceLevelsStore);
  const transcriptRef = useRef<VoiceTranscript>(EMPTY_VOICE_TRANSCRIPT);

  const applyTranscriptEvent = useCallback((event: VoiceTranscriptEvent) => {
    transcriptRef.current = reduceVoiceTranscript(transcriptRef.current, event);
    setTranscript(transcriptRef.current);
  }, []);

  const pushLevel = useCallback(
    (rms: number) => levelsStore.push(rms),
    [levelsStore]
  );

  const reset = useCallback(() => {
    transcriptRef.current = EMPTY_VOICE_TRANSCRIPT;
    setTranscript(EMPTY_VOICE_TRANSCRIPT);
    levelsStore.reset();
  }, [levelsStore]);

  return {
    transcript,
    transcriptRef,
    levelsStore,
    applyTranscriptEvent,
    pushLevel,
    reset,
  };
};
