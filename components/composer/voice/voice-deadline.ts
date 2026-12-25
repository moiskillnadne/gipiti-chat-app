export type VoiceDeadline = {
  /** Aborts when the time is up, or when `cancelSignal` does. */
  signal: AbortSignal;
  /** Gives the deadline `timeoutMs` from now. */
  restart: (timeoutMs: number) => void;
  /** Drops the timer and the listener. */
  dispose: () => void;
};

/**
 * One signal for a timeout and a cancel. Not `AbortSignal.any`: Safari before
 * 17.4 has none, and there the fallback is the only way to dictate.
 */
export const createVoiceDeadline = (
  cancelSignal: AbortSignal,
  timeoutMs: number
): VoiceDeadline => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  let timeoutId = setTimeout(abort, timeoutMs);
  cancelSignal.addEventListener("abort", abort, { once: true });
  if (cancelSignal.aborted) {
    abort();
  }

  return {
    signal: controller.signal,
    restart: (nextTimeoutMs) => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(abort, nextTimeoutMs);
    },
    dispose: () => {
      clearTimeout(timeoutId);
      cancelSignal.removeEventListener("abort", abort);
    },
  };
};
