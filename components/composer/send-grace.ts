/**
 * After the stop-generation button hands its slot back to send, a second click
 * of a double-click would hit send. Send is ignored for this long.
 */
export const SEND_GRACE_AFTER_STOP_MS = 500;

/** Whether a send click at `nowMs` is still inside the grace period. */
export const isInSendGrace = (nowMs: number, readyAtMs: number): boolean =>
  nowMs < readyAtMs;
