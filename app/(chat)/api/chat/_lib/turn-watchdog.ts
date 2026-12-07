/**
 * Provider-silence watchdog for one text turn.
 *
 * It is told about every `onChunk` chunk and every finished step, and measures
 * how long the provider has been silent. It has two modes:
 *  - `enforce`: when a threshold is crossed, `onStall` is called once (the
 *    caller stops the turn);
 *  - `observe`: `onWouldStall` is called at most once and the turn goes on; the
 *    clock keeps measuring `longestSilenceMs`.
 *
 * Enforcement is limited to turns without tools and with a model that
 * certainly does not reason (`selectWatchdogMode`). Elsewhere silence is not
 * provably abnormal: a long document written as a tool argument produces no
 * chunk at all (Google emits the whole call at once, Anthropic streams one
 * complete value at a time), and reasoning summaries arrive in bursts followed
 * by minutes of silent reasoning. The thresholds are to be calibrated from
 * `longestSilenceMs` and the "would stall" log lines in production before
 * enforcement is widened.
 *
 * Phases of a step: it first waits for its first output (`first-chunk`), and
 * the `gap` phase starts with the first `text-delta`, `tool-input-start`,
 * `tool-input-delta` or `tool-call`. Reasoning and source chunks are activity
 * (they end the current silence) but leave the step in the first-output wait.
 * The clock is paused while a tool call is pending or a tool input is still
 * open (`tool-input-start` seen, its `tool-call` not yet). A tool starts only
 * when the step's finish part arrives, so the wait between the last `tool-call`
 * chunk and that finish part is provider time that is not measured either.
 * A step's end restarts the first-output wait. No SDK imports.
 */

/** Silence tolerated after a step's first output. */
export const STALL_GAP_MS = 120_000;
/** Silence tolerated before a step's first output. */
export const STALL_FIRST_CHUNK_MS = 300_000;

export type WatchdogMode = "enforce" | "observe";

export type StallPhase = "first-chunk" | "gap";

export type WouldStallInfo = {
  phase: StallPhase;
  silenceMs: number;
  lastChunkType: string | undefined;
  pendingToolCalls: number;
};

/** The fields of a `streamText` `onChunk` chunk the watchdog reads. */
export type WatchdogChunk = {
  type: string;
  /** `tool-call` and `tool-result` name the call here... */
  toolCallId?: string;
  /** ...`tool-input-start` and `tool-input-delta` here. */
  id?: string;
};

export type TurnWatchdogOptions = {
  mode?: WatchdogMode;
  gapMs?: number;
  /** Undefined: no limit while waiting for a step's first output. */
  firstChunkMs?: number;
  /** Enforce mode: called at most once. */
  onStall?: () => void;
  /** Observe mode: called at most once, the turn goes on. */
  onWouldStall?: (info: WouldStallInfo) => void;
};

export type TurnWatchdog = {
  readonly mode: WatchdogMode;
  /** Begin waiting for the first output of the first step. */
  start: () => void;
  /** A chunk arrived; `pendingToolCalls` is the count after it was applied. */
  noteChunk: (chunk: WatchdogChunk, pendingToolCalls: number) => void;
  /** A step (with its tool results) finished. */
  noteStepFinished: () => void;
  /** Cancel the timer; the statistics stay readable. */
  dispose: () => void;
  /** Longest provider silence seen so far, tool time excluded. */
  readonly longestSilenceMs: number;
  /** Observe mode: a threshold was crossed. */
  readonly wouldStall: boolean;
};

/** Chunks that end the first-output wait and start the gap phase of a step. */
const OUTPUT_CHUNK_TYPES = new Set([
  "text-delta",
  "tool-input-start",
  "tool-input-delta",
  "tool-call",
]);

/**
 * Enforce only where silence is provably abnormal: no app tools and a model
 * that certainly does not reason. Everything else is observed.
 */
export function selectWatchdogMode({
  hasTools,
  isCertainlyNonReasoning,
}: {
  hasTools: boolean;
  isCertainlyNonReasoning: boolean;
}): WatchdogMode {
  return !hasTools && isCertainlyNonReasoning ? "enforce" : "observe";
}

export function createTurnWatchdog({
  mode = "enforce",
  gapMs = STALL_GAP_MS,
  firstChunkMs,
  onStall,
  onWouldStall,
}: TurnWatchdogOptions): TurnWatchdog {
  let stepPhase: StallPhase = "first-chunk";
  let silenceStartedAt: number | undefined;
  let longest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isDone = false;
  let hasWouldStalled = false;
  let lastChunkType: string | undefined;
  let lastPendingToolCalls = 0;
  const openToolInputs = new Set<string>();

  const limitFor = (phase: StallPhase): number | undefined =>
    phase === "gap" ? gapMs : firstChunkMs;

  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  /** Close the open silence segment into the longest-silence record. */
  const closeSilence = () => {
    if (silenceStartedAt !== undefined) {
      longest = Math.max(longest, Date.now() - silenceStartedAt);
      silenceStartedAt = undefined;
    }
  };

  const beginSilence = (phase: StallPhase) => {
    if (isDone) {
      return;
    }
    clearTimer();
    silenceStartedAt = Date.now();
    const limit = limitFor(phase);
    if (limit === undefined) {
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      if (mode === "enforce") {
        isDone = true;
        closeSilence();
        onStall?.();
        return;
      }
      // Observe: report once and keep measuring.
      if (hasWouldStalled) {
        return;
      }
      hasWouldStalled = true;
      onWouldStall?.({
        phase,
        silenceMs: Date.now() - (silenceStartedAt ?? Date.now()),
        lastChunkType,
        pendingToolCalls: lastPendingToolCalls,
      });
    }, limit);
    // Never keep a serverless process / test runner alive just for this timer.
    timer.unref?.();
  };

  return {
    mode,
    start() {
      beginSilence("first-chunk");
    },
    noteChunk(chunk, pendingToolCalls) {
      if (isDone) {
        return;
      }
      closeSilence();
      clearTimer();
      lastChunkType = chunk.type;
      lastPendingToolCalls = pendingToolCalls;

      if (chunk.type === "tool-input-start" && chunk.id !== undefined) {
        openToolInputs.add(chunk.id);
      } else if (chunk.type === "tool-call" && chunk.toolCallId !== undefined) {
        openToolInputs.delete(chunk.toolCallId);
      }
      if (OUTPUT_CHUNK_TYPES.has(chunk.type)) {
        stepPhase = "gap";
      }

      // A tool call is pending (it runs once the step's finish part arrives) or
      // its input is being written: not provider silence.
      // The step's end restarts the clock.
      if (pendingToolCalls > 0 || openToolInputs.size > 0) {
        return;
      }
      beginSilence(stepPhase);
    },
    noteStepFinished() {
      if (isDone) {
        return;
      }
      closeSilence();
      openToolInputs.clear();
      stepPhase = "first-chunk";
      lastPendingToolCalls = 0;
      beginSilence("first-chunk");
    },
    dispose() {
      if (!isDone) {
        closeSilence();
      }
      isDone = true;
      clearTimer();
    },
    get longestSilenceMs() {
      if (silenceStartedAt === undefined) {
        return longest;
      }
      return Math.max(longest, Date.now() - silenceStartedAt);
    },
    get wouldStall() {
      return hasWouldStalled;
    },
  };
}
