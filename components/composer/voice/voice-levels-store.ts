/** The level bars shown in the recording bar. */
export const VOICE_LEVEL_BAR_COUNT = 40;

const EMPTY_LEVELS: number[] = new Array(VOICE_LEVEL_BAR_COUNT).fill(0);

/** RMS of speech is small; the square root spreads it over the bar height. */
export const toDisplayLevel = (rms: number): number =>
  Math.min(1, Math.sqrt(rms) * 1.6);

/**
 * A tiny external store for the microphone levels (about ten updates a second).
 * Only the bars subscribe, so a new level never re-renders the composer.
 */
export type VoiceLevelsStore = {
  subscribe: (listener: () => void) => () => void;
  /** The same array until the next `push` or `reset`. */
  getSnapshot: () => number[];
  push: (rms: number) => void;
  reset: () => void;
};

export const createVoiceLevelsStore = (): VoiceLevelsStore => {
  let levels = EMPTY_LEVELS;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => levels,
    push: (rms) => {
      levels = [...levels.slice(1), toDisplayLevel(rms)];
      notify();
    },
    reset: () => {
      levels = EMPTY_LEVELS;
      notify();
    },
  };
};
