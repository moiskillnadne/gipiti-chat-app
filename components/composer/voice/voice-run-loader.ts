import type { VoiceDictationError } from "./voice-dictation-error";
import type { VoiceRun } from "./voice-run";
import type { VoiceRunCallbacks } from "./voice-run-executor";

/**
 * The code that records and transcribes (capture, stream, fallback) is
 * downloaded when the microphone is first hovered, focused or pressed. What has
 * to happen inside the click (the `AudioContext`) stays in the hook.
 */
const importExecutor = () => import("./voice-run-executor");

/** Starts the download ahead of the click. A failure is left for the click. */
export const preloadVoiceRun = (): void => {
  importExecutor().catch(() => {
    // The click asks again and reports the failure.
  });
};

/**
 * Downloads the executor and runs the dictation with it. A run cancelled during
 * the download never opens the microphone. Rejects when the download fails.
 */
export const loadAndExecuteVoiceRun = async (
  run: VoiceRun,
  callbacks: VoiceRunCallbacks
): Promise<VoiceDictationError | null> => {
  const { executeVoiceRun } = await importExecutor();

  return run.isStopping ? null : executeVoiceRun(run, callbacks);
};
