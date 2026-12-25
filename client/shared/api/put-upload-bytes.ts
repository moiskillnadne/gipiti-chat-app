/** What the store answered to the file's bytes. */
export type PutOutcome =
  | { kind: "sent"; status: number }
  | { kind: "network_error" }
  | { kind: "timeout" };

/** Waits `delayMs`; resolves early when the signal aborts. */
export type Sleep = (delayMs: number, signal?: AbortSignal) => Promise<void>;

export type PutTiming = {
  /** A PUT to `url` is cut after this long (the signed token lives 15 minutes). */
  putTimeoutMs: number;
  /** The wait before the second PUT to `url`. */
  putRetryDelayMs: number;
  /** A PUT to `fallbackUrl` is cut sooner: a blocked network may just hang. */
  fallbackTimeoutMs: number;
  sleep: Sleep;
  now: () => number;
};

export type PutRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  fallbackUrl?: string;
};

export type PutReport = {
  /** What the last attempt got. */
  put: PutOutcome;
  /** Where the last attempt went. */
  requestUrl: string;
  attempts: number;
  /** Whether the file may be in the store, so `complete` may have to wait. */
  mayBeStored: boolean;
};

type Attempt = { url: string; delayMs: number; timeoutMs: number };

const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([403, 404, 408, 429]);

export const isPutSuccessful = (put: PutOutcome): boolean =>
  put.kind === "sent" && put.status >= 200 && put.status < 300;

/** A timeout is final: the bytes are too slow, and again would be as slow. */
const isPutRetryable = (put: PutOutcome): boolean => {
  if (put.kind !== "sent") {
    return put.kind === "network_error";
  }

  return put.status >= 500 || RETRYABLE_STATUSES.has(put.status);
};

/** An answer that does not say whether the store wrote the file. */
const isAnswerLost = (put: PutOutcome): boolean =>
  put.kind !== "sent" || put.status === 408 || put.status >= 500;

/**
 * One attempt without a fallback. With one: the front, the front again after a
 * pause, then the store's own URL.
 */
const planAttempts = (
  { url, fallbackUrl }: PutRequest,
  timing: PutTiming
): Attempt[] => {
  const first = { url, delayMs: 0, timeoutMs: timing.putTimeoutMs };
  if (!fallbackUrl) {
    return [first];
  }

  return [
    first,
    { ...first, delayMs: timing.putRetryDelayMs },
    { url: fallbackUrl, delayMs: 0, timeoutMs: timing.fallbackTimeoutMs },
  ];
};

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && error.name === "TimeoutError";

/**
 * Sends the bytes with the request the server built: its method and exactly its
 * headers, no credentials, no redirects. The body is an untyped `Blob`, so the
 * browser adds no `Content-Type` of its own (the store reads `x-content-type`).
 * Only an abort by the caller is thrown.
 */
const sendOnce = async (
  file: File,
  request: PutRequest,
  { url, timeoutMs }: Attempt,
  signal: AbortSignal | undefined
): Promise<PutOutcome> => {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(url, {
      method: request.method,
      headers: request.headers,
      body: new Blob([file]),
      credentials: "omit",
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal,
    });

    return { kind: "sent", status: response.status };
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }

    return isTimeoutError(error) || timeoutSignal.aborted
      ? { kind: "timeout" }
      : { kind: "network_error" };
  }
};

/**
 * Sends the file's bytes, up to three times when the request has a
 * `fallbackUrl`. Repeating is safe: the store refuses a second write to a
 * pathname, and `complete` decides what happened. No repeated attempt starts at
 * or after `expiresAt`; the first one is always made, so a device whose clock is
 * ahead still uploads. Whatever the store answers is only reported. Resolves to
 * `null` when the caller aborted.
 */
export const putUploadBytes = async (
  file: File,
  request: PutRequest,
  {
    expiresAt,
    signal,
    timing,
  }: { expiresAt: string; signal?: AbortSignal; timing: PutTiming }
): Promise<PutReport | null> => {
  const expiresAtMs = Date.parse(expiresAt);
  const [first, ...retries] = planAttempts(request, timing);
  let wasAnswerLost = false;
  const attemptOnce = async (
    attempt: Attempt,
    attempts: number
  ): Promise<PutReport> => {
    const put = await sendOnce(file, request, attempt, signal);
    // A refusal after a lost answer may be the store refusing a second write.
    wasAnswerLost ||= isAnswerLost(put);
    const mayBeStored = isPutSuccessful(put) || (attempts > 1 && wasAnswerLost);

    return { put, requestUrl: attempt.url, attempts, mayBeStored };
  };

  try {
    let report = await attemptOnce(first, 1);
    for (const attempt of retries) {
      if (!isPutRetryable(report.put)) {
        break;
      }
      if (attempt.delayMs > 0) {
        await timing.sleep(attempt.delayMs, signal);
      }
      if (signal?.aborted) {
        return null;
      }
      if (timing.now() >= expiresAtMs) {
        break;
      }
      report = await attemptOnce(attempt, report.attempts + 1);
    }

    return report;
  } catch {
    // `sendOnce` throws only when the caller aborted.
    return null;
  }
};
