/** Longer than any wait of a browser between the release and its click. */
export const CLICK_WAIT_MS = 400;

export type ClickWatch = {
  /** Runs the task after the click under way. Replaces one that still waits. */
  schedule: (task: () => void) => void;
  cancel: () => void;
  stop: () => void;
};

/**
 * Follows a press from its start to its click. A finger's click comes in a
 * later event than its release, so the release is not the end: only the click
 * is, a cancelled press (a scroll), or a wait with no click (a long press).
 */
export const createClickWatch = (target: EventTarget): ClickWatch => {
  let isPressed = false;
  let waiting: (() => void) | null = null;
  let taskTimer: ReturnType<typeof setTimeout> | undefined;
  let noClickTimer: ReturnType<typeof setTimeout> | undefined;

  const cancel = (): void => {
    waiting = null;
    clearTimeout(taskTimer);
  };

  // After the handlers of the click, not among them.
  const runSoon = (task: () => void): void => {
    taskTimer = setTimeout(task, 0);
  };

  const press = (): void => {
    clearTimeout(noClickTimer);
    isPressed = true;
  };
  const settle = (): void => {
    clearTimeout(noClickTimer);
    isPressed = false;
    if (waiting) {
      const task = waiting;
      waiting = null;
      runSoon(task);
    }
  };
  const release = (): void => {
    clearTimeout(noClickTimer);
    noClickTimer = setTimeout(settle, CLICK_WAIT_MS);
  };

  const listeners = [
    ["pointerdown", press],
    ["pointerup", release],
    ["pointercancel", settle],
    ["click", settle],
  ] as const;
  for (const [type, listener] of listeners) {
    target.addEventListener(type, listener, true);
  }

  return {
    schedule: (task) => {
      cancel();
      if (isPressed) {
        waiting = task;
      } else {
        runSoon(task);
      }
    },
    cancel,
    stop: () => {
      cancel();
      clearTimeout(noClickTimer);
      for (const [type, listener] of listeners) {
        target.removeEventListener(type, listener, true);
      }
    },
  };
};
