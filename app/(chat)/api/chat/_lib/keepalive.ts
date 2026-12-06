/** How often an idle turn stream gets a keep-alive part. */
export const KEEPALIVE_INTERVAL_MS = 15_000;

export type KeepAlive = {
  /** Stops the ticks. Safe to call any number of times. */
  stop: () => void;
};

type StartKeepAliveOptions = {
  /** Writes one keep-alive part into the turn's stream. */
  write: (serverTimeMs: number) => void;
  intervalMs?: number;
  /**
   * The keep-alive clears itself after this long. On Fluid compute an instance
   * outlives the invocation, so `unref` alone does not bound a leaked timer.
   */
  maxLifetimeMs?: number;
  now?: () => number;
};

/**
 * Writes a keep-alive part at a fixed interval so that a proxy or a mobile
 * network does not close a connection that is quiet while a tool runs or the
 * model thinks. The timer is unref'ed: it never keeps the process alive.
 *
 * A write that fails (the stream is already closed) is swallowed: the part
 * carries nothing the turn needs.
 */
export const startKeepAlive = ({
  write,
  intervalMs = KEEPALIVE_INTERVAL_MS,
  maxLifetimeMs,
  now = Date.now,
}: StartKeepAliveOptions): KeepAlive => {
  const timer = setInterval(() => {
    try {
      write(now());
    } catch {
      // A closed stream is not an error for a keep-alive.
    }
  }, intervalMs);
  timer.unref();

  const lifetimeTimer =
    maxLifetimeMs === undefined
      ? undefined
      : setTimeout(() => clearInterval(timer), maxLifetimeMs);
  lifetimeTimer?.unref();

  return {
    stop: () => {
      clearInterval(timer);
      clearTimeout(lifetimeTimer);
    },
  };
};

const NO_KEEPALIVE: KeepAlive = {
  stop: () => {
    // Nothing was started.
  },
};

type KeepAliveWriter = {
  write: (part: {
    type: "data-keepalive";
    data: number;
    transient: true;
  }) => void;
};

/**
 * Starts the keep-alive of a turn's stream, or not: the video handler has its
 * own, so it gets a no-op. Text and image turns get one that writes a transient
 * `data-keepalive` part.
 */
export const startTurnKeepAlive = ({
  mode,
  writer,
  maxLifetimeMs,
}: {
  mode: "text" | "image" | "video";
  writer: KeepAliveWriter;
  maxLifetimeMs: number;
}): KeepAlive => {
  if (mode === "video") {
    return NO_KEEPALIVE;
  }
  return startKeepAlive({
    maxLifetimeMs,
    write: (serverTimeMs) =>
      writer.write({
        type: "data-keepalive",
        data: serverTimeMs,
        transient: true,
      }),
  });
};
