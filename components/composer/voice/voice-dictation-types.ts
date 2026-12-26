import type { VoiceLevelsStore } from "./voice-levels-store";
import type { VoiceTranscript } from "./voice-transcript";

export type VoicePhase = "idle" | "starting" | "recording" | "finalizing";

export type VoiceDictation = {
  phase: VoicePhase;
  /** No live stream: the text will appear after the recording stops. */
  isOffline: boolean;
  transcript: VoiceTranscript;
  elapsedSeconds: number;
  /** Seconds until the recording stops by itself. */
  remainingSeconds: number;
  /** Recent input levels, 0..1, oldest first (subscribe in the bars only). */
  levelsStore: VoiceLevelsStore;
  start: () => void;
  /** Stops recording and keeps the text. */
  finish: () => void;
  /** Stops recording and drops the text. */
  cancel: () => void;
};
