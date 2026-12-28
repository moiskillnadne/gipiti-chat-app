export class BlobTimeLimitError extends Error {
  constructor(timeoutMs: number) {
    super(`Blob call did not finish within ${timeoutMs} ms`);
    this.name = "BlobTimeLimitError";
  }
}

/**
 * Runs one `@vercel/blob` call, retries included, within `timeoutMs`.
 *
 * Not `AbortSignal.timeout()`: it aborts with a `TimeoutError`, and the SDK
 * stops only on an `AbortError`, so it would go on retrying for many minutes.
 * The signal given to `run` is therefore aborted without a reason. The limit
 * also rejects by itself, because the SDK does not look at the signal while it
 * waits between retries. `callerSignal` cancels the call too, and the call
 * then rejects with the caller's reason.
 */
export const withBlobTimeLimit = async <T>(
  timeoutMs: number,
  run: (abortSignal: AbortSignal) => Promise<T>,
  callerSignal?: AbortSignal
): Promise<T> => {
  callerSignal?.throwIfAborted();

  const controller = new AbortController();
  let cancel: (reason: unknown) => void = () => {
    // Replaced at once: the promise below runs its executor synchronously.
  };
  const cancelled = new Promise<never>((_resolve, reject) => {
    cancel = (reason: unknown): void => {
      // Rejected first, so that the SDK's own abort error does not win.
      reject(reason);
      controller.abort();
    };
  });
  const onCallerAbort = (): void => cancel(callerSignal?.reason);
  const timer = setTimeout(
    () => cancel(new BlobTimeLimitError(timeoutMs)),
    timeoutMs
  );
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });

  try {
    return await Promise.race([run(controller.signal), cancelled]);
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
};
