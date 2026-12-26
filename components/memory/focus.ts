/** Moves the focus, once drawn, to the first of the selectors that is there. */
export const focusSoon = (...selectors: (string | null)[]): void => {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      for (const selector of selectors) {
        const element = selector
          ? document.querySelector<HTMLElement>(selector)
          : null;
        if (element) {
          element.focus();
          return;
        }
      }
    });
  });
};

export const FOCUS = {
  addField: "[data-memory-add]:not(:disabled)",
  /** The open memory as a whole: focusing it opens no keyboard. */
  panel: "[data-memory-panel]",
  undo: "[data-memory-undo]",
  fact: (factId: string): string => `[data-fact-edit="${factId}"]`,
} as const;

/**
 * Where the focus goes when what had it is gone: the add field, except on a
 * narrow screen, where a focused field raises the keyboard over the toast.
 */
export const fallbackFocus = (): string =>
  window.matchMedia("(max-width: 767px)").matches
    ? FOCUS.panel
    : FOCUS.addField;
