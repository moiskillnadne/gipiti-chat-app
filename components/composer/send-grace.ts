/**
 * After the stop-generation button hands its slot back to send, a second click
 * of a double-click would hit send. Send is ignored for this long.
 */
export const SEND_GRACE_AFTER_STOP_MS = 500;

/**
 * What decides whether a send click is ignored. The grace follows a press of
 * stop only: an answer that ends by itself, or with an error, starts none, so
 * the user can send again at once.
 */
export type SendGraceState = {
  isStreaming: boolean;
  /** The user pressed stop during the answer that is streaming now. */
  hasStopRequest: boolean;
  /** Send clicks before this time are ignored; 0 while no grace has started. */
  readyAtMs: number;
};

export const createSendGraceState = (isStreaming: boolean): SendGraceState => ({
  isStreaming,
  hasStopRequest: false,
  readyAtMs: 0,
});

/** The user pressed stop. It counts once the answer ends. */
export const withStopRequested = (state: SendGraceState): SendGraceState => ({
  ...state,
  hasStopRequest: true,
});

/**
 * `isStreaming` as the composer sees it now. An answer that ends after a press
 * of stop starts the grace at `nowMs`; a new answer forgets an old press.
 */
export const withStreamingChange = (
  state: SendGraceState,
  isStreaming: boolean,
  nowMs: number
): SendGraceState => {
  if (state.isStreaming === isStreaming) {
    return state;
  }
  if (isStreaming) {
    return { ...state, isStreaming: true, hasStopRequest: false };
  }

  return {
    isStreaming: false,
    hasStopRequest: false,
    readyAtMs: state.hasStopRequest
      ? nowMs + SEND_GRACE_AFTER_STOP_MS
      : state.readyAtMs,
  };
};

/** Whether a send click at `nowMs` is still inside the grace period. */
export const isInSendGrace = (nowMs: number, readyAtMs: number): boolean =>
  nowMs < readyAtMs;
