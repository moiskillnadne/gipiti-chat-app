/** What can still be taken back. */
export type UndoEntry = {
  message: string;
  undo: () => void;
  /** Called once when the chance to undo is over; not called after `undo`. */
  commit?: () => void | Promise<void>;
};

/** Why the countdown stands still. */
export type HoldReason = "hover" | "focus";

export type UndoToastStore = {
  getSnapshot: () => UndoEntry | null;
  subscribe: (listener: () => void) => () => void;
  show: (entry: UndoEntry) => void;
  undo: () => void;
  /** Ends the chance now; resolves when every commit under way is done. */
  commit: () => Promise<void>;
  hold: (reason: HoldReason) => void;
  release: (reason: HoldReason) => void;
};

export const UNDO_DELAY_MS = 6000;

/**
 * One toast with "undo" at a time. A new one, the timeout or `commit` ends the
 * one before. While the pointer or the focus is on it no time passes, and the
 * countdown starts anew afterwards.
 */
export const createUndoToastStore = (
  delayMs: number = UNDO_DELAY_MS
): UndoToastStore => {
  let current: UndoEntry | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const holds = new Set<HoldReason>();
  const running = new Set<Promise<void>>();
  const listeners = new Set<() => void>();

  const set = (entry: UndoEntry | null): void => {
    current = entry;
    for (const listener of listeners) {
      listener();
    }
  };

  const take = (): UndoEntry | null => {
    clearTimeout(timer);
    const entry = current;
    if (entry) {
      set(null);
    }
    return entry;
  };

  /** Starts the commit of `entry` and keeps track of it until it is done. */
  const run = (entry: UndoEntry | null): void => {
    const committed = Promise.resolve(entry?.commit?.()).finally(() => {
      running.delete(committed);
    });
    running.add(committed);
  };

  const settle = async (): Promise<void> => {
    await Promise.all([...running]);
  };

  const commit = (): Promise<void> => {
    holds.clear();
    run(take());
    return settle();
  };

  const startTimer = (): void => {
    clearTimeout(timer);
    if (current && holds.size === 0) {
      timer = setTimeout(commit, delayMs);
    }
  };

  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    show: (entry) => {
      // The same element stays on screen, so a pointer or focus on it holds on.
      run(take());
      set(entry);
      startTimer();
    },
    undo: () => {
      holds.clear();
      take()?.undo();
    },
    commit,
    hold: (reason) => {
      holds.add(reason);
      clearTimeout(timer);
    },
    release: (reason) => {
      if (holds.delete(reason)) {
        startTimer();
      }
    },
  };
};
