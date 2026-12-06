/**
 * The function time limit of `POST /api/chat`, in seconds.
 *
 * Next requires a literal `export const maxDuration` on the route file itself,
 * so the route keeps its own copy; `__tests__/turn-limit.test.ts` fails when the
 * two differ. The stream route reads this one to tell a turn that may still run
 * from one that is over.
 */
export const CHAT_TURN_MAX_DURATION_SECONDS = 800;

/** Slack on top of the limit for the stream row's clock and a slow start. */
export const CHAT_TURN_MARGIN_MS = 60_000;
