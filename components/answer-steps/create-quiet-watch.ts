/** After this long without news the line says «Всё ещё думаю…». */
export const STILL_THINKING_MS = 12_000;

export type QuietWatch = {
  /** Call with what is known now; equal news does not restart the wait. */
  watch: (newsKey: string) => void;
  dispose: () => void;
};

type QuietWatchOptions = {
  onChange: (isQuiet: boolean) => void;
  /** When the wait for the first news began, if it was before now. */
  since?: number | null;
};

export const createQuietWatch = ({
  onChange,
  since = null,
}: QuietWatchOptions): QuietWatch => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastNewsKey: string | null = null;
  let quietSince = since ?? Date.now();

  return {
    watch: (newsKey) => {
      if (lastNewsKey !== null && newsKey !== lastNewsKey) {
        quietSince = Date.now();
        onChange(false);
      }
      lastNewsKey = newsKey;
      clearTimeout(timer);
      const wait = quietSince + STILL_THINKING_MS - Date.now();
      timer = setTimeout(() => onChange(true), Math.max(0, wait));
    },
    dispose: () => clearTimeout(timer),
  };
};
