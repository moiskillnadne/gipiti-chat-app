const STORAGE_KEY = "gipiti:analytics-sequence";

/**
 * A number that only grows within a tab, across full page loads. Without a
 * usable storage it grows within the loaded page.
 */
export const createSequence = (
  getStorage: () => Pick<Storage, "getItem" | "setItem">
): (() => number) => {
  let last = 0;

  const readStored = (): number => {
    try {
      return Number(getStorage().getItem(STORAGE_KEY)) || 0;
    } catch {
      return 0;
    }
  };

  return () => {
    last = Math.max(last, readStored()) + 1;
    try {
      getStorage().setItem(STORAGE_KEY, String(last));
    } catch {
      // The in-memory count serves this page.
    }

    return last;
  };
};
