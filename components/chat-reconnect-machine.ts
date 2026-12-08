import type { LoopOutcome, ReconnectSource } from "@/components/chat-reconnect";
import type { ProbeResult } from "@/components/chat-turn-state";

/** Pauses between questions to the server: 1, 2, 4, 8 s, then every 15 s. */
const BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000];
const BACKOFF_CAP_MS = 15_000;

/** The first wait of each source. */
const INITIAL_WAIT_MS: Record<ReconnectSource, number> = {
  // The connection just dropped: give the server a moment.
  lost_turn: 1000,
  // The page just opened: look at once.
  mount: 0,
  // A reset right after the body was delivered can beat the server's save.
  send_check: 1500,
};

/**
 * `not_stored` proves nothing in the first seconds after a request started:
 * the server saves the message only after parsing, auth, the rate limit and the
 * turn slot, and does not look at the request's signal before that. Until this
 * long after the failed request began, it counts as `pending`.
 */
export const NOT_STORED_GRACE_MS = 20_000;

export const getBackoffMs = (stepIndex: number): number =>
  BACKOFF_MS[stepIndex] ?? BACKOFF_CAP_MS;

/** The wait before the next question, after `failures` questions that got no answer. */
export const getWaitMs = (
  source: ReconnectSource,
  failures: number
): number => {
  if (failures === 0) {
    return INITIAL_WAIT_MS[source];
  }
  // A lost turn starts at the first step (1 s) for its first wait already.
  return getBackoffMs(source === "lost_turn" ? failures : failures - 1);
};

export type LoopPhase =
  | "idle"
  | "waiting"
  | "offline"
  | "probing"
  | "replaying"
  | "done";

export type LoopState = {
  phase: LoopPhase;
  source: ReconnectSource | null;
  /** Questions (or replays) that got no answer. */
  failures: number;
  /** A live replay was seen in this run: the turn existed. */
  hasSeenReplay: boolean;
  /** When the request the loop is about began (ms). */
  startedAtMs: number;
};

export const INITIAL_LOOP_STATE: LoopState = {
  phase: "idle",
  source: null,
  failures: 0,
  hasSeenReplay: false,
  startedAtMs: 0,
};

export type LoopEvent =
  | {
      type: "start";
      source: ReconnectSource;
      /** When the request that failed (or the page) began. */
      startedAtMs: number;
      /** The user message to ask about is known; without it the loop ends at once. */
      hasAnchor: boolean;
    }
  | { type: "wait_elapsed"; isOnline: boolean }
  | { type: "online" }
  | { type: "probe_result"; result: ProbeResult; nowMs: number }
  | {
      type: "replay_ended";
      verdict: "answered" | "stream_error" | "lost" | "aborted";
    }
  | { type: "stop"; isTurnKnown: boolean }
  | { type: "cancel" }
  | { type: "unmount" }
  | { type: "deadline" };

export type LoopEffect =
  | { type: "arm_deadline" }
  | { type: "wait"; ms: number }
  | { type: "wait_online" }
  | { type: "probe" }
  /** Drop the partial answer and resume into the live replay. */
  | { type: "replay" }
  /** Break whatever is in flight; `replay`: the resumed read is the active request. */
  | { type: "abort"; replay: boolean }
  | { type: "finish"; outcome: LoopOutcome; source: ReconnectSource };

type Step = { state: LoopState; effects: LoopEffect[] };

const isActive = (phase: LoopPhase): boolean =>
  phase !== "idle" && phase !== "done";

const keep = (state: LoopState): Step => ({ state, effects: [] });

const end = (
  state: LoopState,
  outcome: LoopOutcome,
  hasInFlight: boolean
): Step => ({
  state: { ...state, phase: "done" },
  effects: [
    ...(hasInFlight
      ? [{ type: "abort", replay: state.phase === "replaying" } as const]
      : []),
    { type: "finish", outcome, source: state.source ?? "lost_turn" },
  ],
});

/** Another question after a wait. */
const retryLater = (state: LoopState): Step => {
  const failures = state.failures + 1;
  return {
    state: { ...state, phase: "waiting", failures },
    effects: [
      { type: "wait", ms: getWaitMs(state.source ?? "lost_turn", failures) },
    ],
  };
};

const onProbeResult = (
  state: LoopState,
  result: ProbeResult,
  nowMs: number
): Step => {
  if (result.kind === "refused") {
    return end(
      state,
      result.status === 401 ? "refused_unauthorized" : "refused",
      false
    );
  }
  if (result.kind === "live") {
    return {
      state: { ...state, phase: "replaying", hasSeenReplay: true },
      effects: [{ type: "replay" }],
    };
  }
  if (result.kind === "failed") {
    return retryLater(state);
  }
  switch (result.state) {
    case "finished":
      return end(state, "answered_finished", false);
    case "outdated":
      // A later message exists: this view of the chat is stale.
      return end(state, "outdated", false);
    case "abandoned":
    case "not_stored":
      // After a replay the turn existed: never invite a re-send then.
      if (state.hasSeenReplay) {
        return end(state, "given_up", false);
      }
      if (state.source === "send_check" && result.state === "not_stored") {
        // Too early to be sure the server will not save it still.
        return nowMs - state.startedAtMs < NOT_STORED_GRACE_MS
          ? retryLater(state)
          : end(state, "send_not_stored", false);
      }
      return end(state, "abandoned", false);
    default:
      // `pending`: the turn may still be running.
      return retryLater(state);
  }
};

/**
 * One transition of the reconnect loop. The loop ends only on an answer, a
 * state that says there will be none (`abandoned`, `not_stored`), a stream
 * error, Stop, a cancel, unmount, or the last-resort deadline: never on a
 * count of attempts. Pure: the hook runs the effects.
 */
export const transition = (state: LoopState, event: LoopEvent): Step => {
  if (event.type === "start") {
    if (isActive(state.phase)) {
      return keep(state);
    }
    const started: LoopState = {
      phase: "waiting",
      source: event.source,
      failures: 0,
      hasSeenReplay: false,
      startedAtMs: event.startedAtMs,
    };
    if (!event.hasAnchor) {
      // Nothing to ask about: do not spin until the deadline.
      return end({ ...started, phase: "done" }, "given_up", false);
    }
    return {
      state: started,
      effects: [
        { type: "arm_deadline" },
        { type: "wait", ms: getWaitMs(event.source, 0) },
      ],
    };
  }
  if (!isActive(state.phase)) {
    return keep(state);
  }

  switch (event.type) {
    case "stop":
      // Without a turn id Stop cannot tell the server to stop: the turn goes on.
      return end(
        state,
        event.isTurnKnown ? "stopped" : "stopped_unknown_turn",
        true
      );
    case "cancel":
      return end(state, "cancelled", true);
    case "unmount":
      return end(state, "unmounted", true);
    case "deadline":
      return end(state, "given_up", true);
    case "wait_elapsed":
      if (state.phase !== "waiting") {
        return keep(state);
      }
      return event.isOnline
        ? {
            state: { ...state, phase: "probing" },
            effects: [{ type: "probe" }],
          }
        : {
            state: { ...state, phase: "offline" },
            effects: [{ type: "wait_online" }],
          };
    case "online":
      return state.phase === "offline"
        ? {
            state: { ...state, phase: "probing" },
            effects: [{ type: "probe" }],
          }
        : keep(state);
    case "probe_result":
      return state.phase === "probing"
        ? onProbeResult(state, event.result, event.nowMs)
        : keep(state);
    case "replay_ended":
      if (state.phase !== "replaying") {
        return keep(state);
      }
      if (event.verdict === "answered") {
        return end(state, "answered_replay", false);
      }
      if (event.verdict === "stream_error") {
        return end(state, "stream_error", false);
      }
      return event.verdict === "aborted"
        ? end(state, "cancelled", false)
        : retryLater(state);
    default:
      return keep(state);
  }
};
