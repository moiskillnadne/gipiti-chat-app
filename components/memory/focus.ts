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
  heading: "[data-memory-heading]",
  addField: "[data-memory-add]:not(:disabled)",
  undo: "[data-memory-undo]",
  clear: "[data-memory-clear]",
  fact: (factId: string): string => `[data-fact-edit="${factId}"]`,
} as const;
