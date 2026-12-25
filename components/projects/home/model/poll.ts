type FilePollOptions = {
  intervalMs: number;
  /** A hidden tab is not asked. */
  isVisible: () => boolean;
  /** Runs every time: the age of a file moves on without an answer. */
  onTick: () => void;
  refresh: () => void;
};

/** Asks again at a steady pace; returns what stops it. */
export const startFilePoll = ({
  intervalMs,
  isVisible,
  onTick,
  refresh,
}: FilePollOptions): (() => void) => {
  const timer = setInterval(() => {
    onTick();
    if (isVisible()) {
      refresh();
    }
  }, intervalMs);

  return () => clearInterval(timer);
};
