/**
 * How long a relayed answer may take, from the moment the request was
 * forwarded. The route lives at most 800 s (`maxDuration`); after the answer
 * ends there is the lookup (`DEFAULT_LOOKUP_SCHEDULE`, about 40 s) and the
 * charge, so the answer gets 700 s. There is no idle timeout: a reasoning
 * model may stay silent for minutes, and a false stop would charge the whole
 * budget for an empty answer.
 */
export const ANSWER_DEADLINE_MS = 700_000;

export type StreamLimits = {
  /** The answer (stream or body) must end this long after it starts. */
  deadlineMs: number;
};

export const DEFAULT_STREAM_LIMITS: StreamLimits = {
  deadlineMs: ANSWER_DEADLINE_MS,
};

const ignoreFailure = (): void => {
  // Nobody is left to tell.
};

export type TimedRead =
  | { kind: "chunk"; value: Uint8Array }
  | { kind: "done" }
  | { kind: "deadline" };

/**
 * One read of a stream that gives up at the deadline. A read left pending is
 * abandoned (the caller cancels the reader, which settles it); its rejection
 * is absorbed.
 */
export const readWithLimits = async ({
  reader,
  deadlineAtMs,
  nowMs = Date.now,
}: {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  deadlineAtMs: number;
  nowMs?: () => number;
}): Promise<TimedRead> => {
  const remainingMs = deadlineAtMs - nowMs();
  if (remainingMs <= 0) {
    return { kind: "deadline" };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<TimedRead>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "deadline" }), remainingMs);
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
