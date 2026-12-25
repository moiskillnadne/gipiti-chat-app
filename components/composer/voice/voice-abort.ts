/** Resolves when the signal aborts, at once if it already has. */
export const whenAborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

/** Rejects when the signal aborts, for a call that cannot be given one. */
export const raceAbort = <Value>(
  promise: Promise<Value>,
  signal: AbortSignal
): Promise<Value> =>
  Promise.race([
    promise,
    whenAborted(signal).then((): never => {
      throw new DOMException("The wait was stopped", "AbortError");
    }),
  ]);
