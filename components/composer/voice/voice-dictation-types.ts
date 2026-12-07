import type { VoiceTranscript } from "./voice-transcript";

export type VoicePhase = "idle" | "starting" | "recording" | "finalizing";

export type VoiceDictation = {
  phase: VoicePhase;
  transcript: VoiceTranscript;
  elapsedSeconds: number;
  /** Seconds until the recording stops by itself. */
  remainingSeconds: number;
  /** Recent input levels, 0..1, oldest first. */
  levels: number[];
  start: () => void;
  /** Stops recording and keeps the text. */
  finish: () => void;
  /** Stops recording and drops the text. */
  cancel: () => void;
};
