/** Safari has no `requestIdleCallback`; this long after load stands in. */
const IDLE_FALLBACK_MS = 2000;

/**
 * Runs `task` once the page has loaded and the browser is idle. Returns a
 * function that cancels it.
 */
export const whenIdle = (task: () => void): (() => void) => {
  let cancel = (): void => {
    // Replaced as soon as there is something to cancel.
  };

  const schedule = (): void => {
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(task);
      cancel = () => window.cancelIdleCallback(handle);
      return;
    }
    const timer = window.setTimeout(task, IDLE_FALLBACK_MS);
    cancel = () => window.clearTimeout(timer);
  };

  if (document.readyState === "complete") {
    schedule();
  } else {
    window.addEventListener("load", schedule, { once: true });
    cancel = () => window.removeEventListener("load", schedule);
  }

  return () => cancel();
};
