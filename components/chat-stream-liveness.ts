/**
 * An armed stream (one that proved live delivery of keep-alives, which the
 * server sends every 15 s) that is silent this long is a lost connection:
 * three periods.
 */
export const STREAM_LIVENESS_TIMEOUT_MS = 45_000;

/** Two keep-alives read this far apart (min..max) prove the delivery is live. */
export const KEEPALIVE_MIN_GAP_MS = 10_000;
export const KEEPALIVE_MAX_GAP_MS = 30_000;

/** A timer later than this was suspended (frozen tab, sleep), not silent. */
export const TIMER_LATE_TOLERANCE_MS = 2000;

/** After a late timer, how long a byte still has to arrive. */
export const LATE_TIMER_GRACE_MS = 5000;

/**
 * The marker of a keep-alive part: its own `type` field. The server writes
 * `JSON.stringify` output without spaces and quotes inside a JSON string are
 * escaped, so this literal can only come from a part's `type`, never from
 * model or tool text. A video turn has none (it re-emits its
 * `data-mediaGeneration` part instead, which is deliberately not a marker), so
 * the watchdog never arms there and a video stream behaves as it did before.
 */
const KEEPALIVE_MARKER = '"type":"data-keepalive"';

/** Its `name`, so the client log tells a silent drop from a refused fetch. */
export const STREAM_LIVENESS_ERROR_NAME = "StreamLivenessTimeout";

type TimerHandle = ReturnType<typeof setTimeout>;

export type LivenessTimers = {
  setTimer: (callback: () => void, delayMs: number) => TimerHandle;
  clearTimer: (handle: TimerHandle) => void;
};

const DEFAULT_TIMERS: LivenessTimers = {
  setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer: (handle) => clearTimeout(handle),
};

type WatchOptions = {
  /** Called once when the connection is declared lost: abort the fetch. */
  onLost: () => void;
  /** Called once when the body ends for any reason (done, error, cancel, lost). */
  onEnd?: () => void;
  timeoutMs?: number;
  timers?: LivenessTimers;
  /** Wall clock in ms. */
  now?: () => number;
};

/** A lost connection, as every other dropped read: a `TypeError`. */
const createLivenessError = (): TypeError => {
  const error = new TypeError("The chat stream went silent");
  error.name = STREAM_LIVENESS_ERROR_NAME;
  return error;
};

/**
 * Replaces a `TypeError` of a failed read with one whose message mentions
 * neither "fetch" nor "network", and keeps the original as `cause`.
 *
 * The AI SDK treats a `TypeError` whose message contains "fetch" or "network"
 * (browsers word a cut read differently, e.g. "network error", "Failed to
 * fetch", "NetworkError when attempting to fetch resource.", "The network
 * connection was lost.") as a disconnect and remembers the partial answer in
 * its `resumableStreamState`. This app reconnects on its own: it drops the
 * partial answer and the server replays the whole stream from the start with
 * the same message id. The neutral message keeps the SDK from remembering the
 * partial answer at all. The SDK's own second guard is the replay reset: a
 * resumed stream resets its state at the first `start` part while the
 * transport's `resumeStreamIsReplay` is true (the `DefaultChatTransport`
 * default, forwarded by `useChat` in `@ai-sdk/react` 4.x), so the text is not
 * doubled even for a raw network wording. Keep both: this one does not depend
 * on the transport flag.
 * The class stays `TypeError`,
 * so `describeChatError` classifies it as before. Anything else (above all an
 * `AbortError`) is returned unchanged.
 */
export const toNeutralReadError = (error: unknown): unknown => {
  if (!(error instanceof TypeError)) {
    return error;
  }
  return new TypeError("The chat stream was cut", { cause: error });
};

const countOccurrences = (text: string, marker: string): number =>
  text.split(marker).length - 1;

/**
 * Returns `source` with a liveness watchdog on its bytes.
 *
 * It arms only on proof of LIVE delivery: two keep-alives that arrived in two
 * separate reads 10 to 30 s apart. One keep-alive does not prove it (a proxy
 * that flushes in blocks passes the first inside a block of text), and neither
 * does a replay burst (several within milliseconds) or a block flush (two in
 * one read). Until armed nothing is watched.
 *
 * Once armed, a read that gets no byte for `timeoutMs` errors the stream with
 * a `TypeError` and calls `onLost` once. A timer that fires much later than
 * its deadline was suspended, not silent: it gets a short grace for a byte
 * that is already waiting. The timer runs only while a read is pending, so a
 * slow consumer never trips it, and it is cleared on every end of the stream.
 * Chunks pass through untouched and in order.
 */
export const watchStreamLiveness = (
  source: ReadableStream<Uint8Array>,
  {
    onLost,
    onEnd,
    timeoutMs = STREAM_LIVENESS_TIMEOUT_MS,
    timers = DEFAULT_TIMERS,
    now = Date.now,
  }: WatchOptions
): ReadableStream<Uint8Array> => {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  let isArmed = false;
  let isEnded = false;
  let scanTail = "";
  let lastKeepaliveAt: number | null = null;
  let timerHandle: TimerHandle | null = null;

  const clearWatch = (): void => {
    if (timerHandle !== null) {
      timers.clearTimer(timerHandle);
      timerHandle = null;
    }
  };

  const finish = (): void => {
    if (isEnded) {
      return;
    }
    isEnded = true;
    clearWatch();
    onEnd?.();
  };

  const scanForKeepalive = (chunk: Uint8Array): void => {
    // Streaming decode keeps a split multi-byte character intact; the tail
    // keeps a marker split across two chunks (it is shorter than a marker, so
    // a marker is never counted twice).
    const text = scanTail + decoder.decode(chunk, { stream: true });
    scanTail = text.slice(-(KEEPALIVE_MARKER.length - 1));
    const keepaliveCount = countOccurrences(text, KEEPALIVE_MARKER);
    if (keepaliveCount === 0) {
      return;
    }
    const readAt = now();
    const gap = lastKeepaliveAt === null ? null : readAt - lastKeepaliveAt;
    lastKeepaliveAt = readAt;
    // Two in one read is a block flush, not two arrivals.
    isArmed =
      keepaliveCount === 1 &&
      gap !== null &&
      gap >= KEEPALIVE_MIN_GAP_MS &&
      gap <= KEEPALIVE_MAX_GAP_MS;
  };

  const startWatch = (
    controller: ReadableStreamDefaultController<Uint8Array>
  ): void => {
    const lose = (): void => {
      timerHandle = null;
      if (isEnded) {
        return;
      }
      finish();
      controller.error(createLivenessError());
      reader.cancel().catch(() => {
        // The connection is gone; there is nothing left to release.
      });
      onLost();
    };
    const deadline = now() + timeoutMs;
    timerHandle = timers.setTimer(() => {
      timerHandle = null;
      if (isEnded) {
        return;
      }
      if (now() - deadline > TIMER_LATE_TOLERANCE_MS) {
        timerHandle = timers.setTimer(lose, LATE_TIMER_GRACE_MS);
        return;
      }
      lose();
    }, timeoutMs);
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (isEnded) {
        return;
      }
      if (isArmed) {
        startWatch(controller);
      }
      try {
        const { done, value } = await reader.read();
        clearWatch();
        if (isEnded) {
          return;
        }
        if (done) {
          finish();
          controller.close();
          return;
        }
        if (!isArmed) {
          scanForKeepalive(value);
        }
        controller.enqueue(value);
      } catch (error: unknown) {
        if (isEnded) {
          return;
        }
        finish();
        controller.error(toNeutralReadError(error));
      }
    },
    async cancel(reason) {
      finish();
      await reader.cancel(reason);
    },
  });
};

type FetchFunction = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

const isEventStream = (response: Response): boolean =>
  response.ok &&
  response.body !== null &&
  (response.headers.get("content-type") ?? "").includes("text/event-stream");

/**
 * Wraps a fetch so the body of a stream response is watched. A JSON error
 * body, a 204 or any other response is returned as it came. The fetch gets its
 * own abort controller, linked to the caller's signal, so a lost connection
 * can release the socket while a Stop still aborts as before. The link is
 * released when the body ends or the fetch rejects.
 */
export const withStreamLiveness =
  (baseFetch: FetchFunction): FetchFunction =>
  async (input, init) => {
    const controller = new AbortController();
    const cleanup = new AbortController();
    const callerSignal = init?.signal;
    if (callerSignal?.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal?.addEventListener(
        "abort",
        () => controller.abort(callerSignal.reason),
        { once: true, signal: cleanup.signal }
      );
    }

    let response: Response;
    try {
      response = await baseFetch(input, { ...init, signal: controller.signal });
    } catch (error: unknown) {
      cleanup.abort();
      throw toNeutralReadError(error);
    }
    if (!(isEventStream(response) && response.body)) {
      return response;
    }
    return new Response(
      watchStreamLiveness(response.body, {
        onLost: () => controller.abort(),
        onEnd: () => cleanup.abort(),
      }),
      {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      }
    );
  };
