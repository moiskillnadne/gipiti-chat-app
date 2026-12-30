/** After this long without news the line says «Всё ещё думаю…». */
export const STILL_THINKING_MS = 12_000;

/**
 * Text after a step is taken for the answer, not for a remark between two
 * steps, once it has gone on this long without a new step.
 */
export const ANSWER_SETTLE_MS = 1500;

export type StillnessWatch = {
  /** Call with what is known now; equal news does not restart the wait. */
  watch: (newsKey: string) => void;
  dispose: () => void;
};

type StillnessWatchOptions = {
  delayMs: number;
  /** Told which news stayed the latest for `delayMs`. */
  onStill: (newsKey: string) => void;
  /** When the wait for the first news began, if it was before now. */
  since?: number | null;
};

export const createStillnessWatch = ({
  delayMs,
  onStill,
  since = null,
}: StillnessWatchOptions): StillnessWatch => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastNewsKey: string | null = null;
  let stillSince = since ?? Date.now();

  return {
    watch: (newsKey) => {
      if (lastNewsKey !== null && newsKey !== lastNewsKey) {
        stillSince = Date.now();
      }
      lastNewsKey = newsKey;
      clearTimeout(timer);
      const wait = stillSince + delayMs - Date.now();
      timer = setTimeout(() => onStill(newsKey), Math.max(0, wait));
    },
    dispose: () => clearTimeout(timer),
  };
};
