import type { ResumableStreamContext } from "resumable-stream";

/**
 * How long the resumable-stream library gets to answer before the turn goes on
 * without resume. It does Redis round trips before it starts the stream, and a
 * Redis that stopped answering would otherwise hold the turn until the
 * function timeout, with no model call made.
 */
export const RESUMABLE_STREAM_START_TIMEOUT_MS = 5000;

export type TurnStream = {
  stream: ReadableStream<string>;
  /** False: nothing is replayable, so a dropped connection means stop. */
  isResumable: boolean;
};

type CreateTurnStreamInput = {
  streamContext: ResumableStreamContext;
  streamId: string;
  makeStream: () => ReadableStream<string>;
  logContext: { chatId: string; turnId: string };
  /**
   * Called once, right before the bare stream is built (only on the bare
   * path): the stream's producer starts at once, so what must be in place
   * before it (abort wiring, `after()` hooks) is registered here.
   */
  onFallback: () => void;
  timeoutMs?: number;
};

export type RaceOutcome<Value> =
  | { status: "settled"; value: Value }
  | { status: "rejected"; error: unknown }
  | { status: "timeout" };

/**
 * Waits for `promise` for at most `timeoutMs`. Never rejects. A promise that
 * settles after the timeout is handed to `onLateSettle` (a late rejection can
 * never become an unhandled one).
 */
export const raceWithTimeout = async <Value>(
  promise: Promise<Value>,
  timeoutMs: number,
  onLateSettle: (outcome: RaceOutcome<Value>) => void
): Promise<RaceOutcome<Value>> => {
  let isTimedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<RaceOutcome<Value>>((resolve) => {
    timer = setTimeout(() => {
      isTimedOut = true;
      resolve({ status: "timeout" });
    }, timeoutMs);
    timer.unref?.();
  });
  const settled = promise.then(
    (value): RaceOutcome<Value> => ({ status: "settled", value }),
    (error: unknown): RaceOutcome<Value> => ({ status: "rejected", error })
  );
  // Observes the outcome after the timeout fired.
  settled.then((outcome) => {
    if (isTimedOut) {
      onLateSettle(outcome);
    }
  });

  try {
    return await Promise.race([settled, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const closedStream = (): ReadableStream<string> =>
  new ReadableStream<string>({
    start(controller) {
      controller.close();
    },
  });

/**
 * Creates the turn's stream through the resumable-stream library, but never
 * waits for it longer than `timeoutMs`. The turn's stream has exactly one
 * owner, decided once: the library (it called `makeStream` first) or us (we
 * stream without resume). Whoever loses gets an empty closed stream, so a
 * library call that wakes up late cannot start a second model call.
 */
export async function createTurnStream({
  streamContext,
  streamId,
  makeStream,
  logContext,
  onFallback,
  timeoutMs = RESUMABLE_STREAM_START_TIMEOUT_MS,
}: CreateTurnStreamInput): Promise<TurnStream> {
  let owner: "resumable" | "bare" | undefined;
  // The abandoned library call may sit in Redis's offline queue for a long
  // outage; it must not keep the turn's closure (history, context) alive.
  let makeTurnStream: (() => ReadableStream<string>) | undefined = makeStream;

  const makeStreamOnce = (): ReadableStream<string> => {
    if (owner || !makeTurnStream) {
      return closedStream();
    }
    owner = "resumable";
    return makeTurnStream();
  };

  const libraryPromise = streamContext.createNewResumableStream(
    streamId,
    makeStreamOnce
  );

  const outcome = await raceWithTimeout(
    libraryPromise,
    timeoutMs,
    (lateOutcome) => {
      // Only the fallback abandons the promise; otherwise the caller below
      // awaits it and sees the rejection itself.
      if (owner === "bare" && lateOutcome.status === "rejected") {
        console.warn(
          "[chat-stream] resumable stream failed after the fallback",
          logContext,
          lateOutcome.error
        );
      }
    }
  );

  if (outcome.status === "settled" && outcome.value) {
    return { stream: outcome.value, isResumable: true };
  }

  if (owner === "resumable") {
    // The library already started the turn, so it stays the owner and its
    // answer (or its rejection, as before) is the turn's stream.
    const stream = await libraryPromise;
    if (!stream) {
      throw new Error(
        "resumable stream started the turn but returned no stream"
      );
    }
    return { stream, isResumable: true };
  }

  // Timeout, rejection, or a resolved null (the library saw a finished stream
  // under this id and did not run `makeStream`): the turn still has to run.
  owner = "bare";
  makeTurnStream = undefined;
  console.warn(
    "[chat-stream] resumable stream unavailable, streaming without resume",
    {
      ...logContext,
      reason: outcome.status === "timeout" ? "timeout" : "error",
    },
    outcome.status === "rejected" ? outcome.error : undefined
  );
  onFallback();
  return { stream: makeStream(), isResumable: false };
}
