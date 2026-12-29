declare global {
  // biome-ignore lint/nursery/useConsistentTypeDefinitions: <We have to extend the document object>
  interface Document {
    prerendering?: boolean;
  }
}

const ACTIVATION_EVENT = "prerenderingchange";

const noop = (): void => {
  // Nothing was scheduled.
};

/**
 * Runs `task` now, or, on a page the browser is prerendering, once the visitor
 * opens it: a prerendered page nobody saw must not count. Returns a cancel.
 */
export const whenPageActivated = (task: () => void): (() => void) => {
  if (typeof document === "undefined" || !document.prerendering) {
    task();
    return noop;
  }
  document.addEventListener(ACTIVATION_EVENT, task, { once: true });

  return () => {
    document.removeEventListener(ACTIVATION_EVENT, task);
  };
};
