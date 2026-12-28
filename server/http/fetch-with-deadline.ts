/** A call to another service did not finish within its own time limit. */
export class OutboundTimeoutError extends Error {
  readonly operation: string;
  readonly timeoutMs: number;

  constructor(operation: string, timeoutMs: number, options?: ErrorOptions) {
    super(`${operation} did not answer within ${timeoutMs} ms`, options);
    this.name = "OutboundTimeoutError";
    this.operation = operation;
    this.timeoutMs = timeoutMs;
  }
}

type FetchWithDeadlineInput<T> = {
  url: string;
  init?: RequestInit;
  /** What the call is, for the error and the log: no query string, no ids. */
  operation: string;
  timeoutMs: number;
  /** The caller's own stop. It aborts the request and is not a timeout. */
  signal?: AbortSignal;
  /** Read the body here: the time limit covers it as well as the headers. */
  read: (response: Response) => Promise<T>;
};

/**
 * `fetch` with a time limit over the headers AND the body. Throws
 * `OutboundTimeoutError` when the limit passed; every other failure, the
 * caller's abort included, is rethrown as it is.
 */
export const fetchWithDeadline = async <T>({
  url,
  init,
  operation,
  timeoutMs,
  signal,
  read,
}: FetchWithDeadlineInput<T>): Promise<T> => {
  const deadline = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    return await read(response);
  } catch (error) {
    if (deadline.aborted && !signal?.aborted) {
      throw new OutboundTimeoutError(operation, timeoutMs, { cause: error });
    }
    throw error;
  }
};
