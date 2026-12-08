/**
 * Limits on how long a relayed stream may stall or run. The route lives at
 * most 800 s (`maxDuration`); after the stream ends there is the lookup
 * (`DEFAULT_LOOKUP_SCHEDULE`, about 40 s) and the charge, so the stream gets
 * 700 s from the moment the request was forwarded.
 */
export const STREAM_IDLE_TIMEOUT_MS = 120_000;
export const STREAM_DEADLINE_MS = 700_000;

export type StreamLimits = {
  /** No byte from the upstream for this long ends the stream. */
  idleTimeoutMs: number;
  /** The stream ends this long after it starts, however it is going. */
  deadlineMs: number;
};

export const DEFAULT_STREAM_LIMITS: StreamLimits = {
  idleTimeoutMs: STREAM_IDLE_TIMEOUT_MS,
  deadlineMs: STREAM_DEADLINE_MS,
};

const ignoreFailure = (): void => {
  // Nobody is left to tell.
};

export type TimedRead =
  | { kind: "chunk"; value: Uint8Array }
  | { kind: "done" }
  | { kind: "idle" }
  | { kind: "deadline" };

/**
 * One read of a stream that gives up after the idle timeout or at the
 * deadline, whichever comes first. A read left pending is abandoned (the
 * caller cancels the reader, which settles it); its rejection is absorbed.
 */
export const readWithLimits = async ({
  reader,
  idleTimeoutMs,
  deadlineAtMs,
  nowMs = Date.now,
}: {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  idleTimeoutMs: number;
  deadlineAtMs: number;
  nowMs?: () => number;
}): Promise<TimedRead> => {
  const remainingMs = deadlineAtMs - nowMs();
  if (remainingMs <= 0) {
    return { kind: "deadline" };
  }
  const isDeadlineFirst = remainingMs <= idleTimeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<TimedRead>((resolve) => {
    timer = setTimeout(
      () => resolve({ kind: isDeadlineFirst ? "deadline" : "idle" }),
      Math.min(remainingMs, idleTimeoutMs)
    );
  });
  const read = reader.read();
  // If the timer wins, a later failure of this read has nobody to tell.
  read.catch(ignoreFailure);

  try {
    return await Promise.race([
      read.then(
        (result): TimedRead =>
          result.done
            ? { kind: "done" }
            : { kind: "chunk", value: result.value }
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
};
