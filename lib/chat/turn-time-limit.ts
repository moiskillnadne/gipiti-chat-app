/**
 * How long a chat turn can run on the server: the `maxDuration` of
 * `app/(chat)/api/chat/route.ts` (a route file cannot be imported from the
 * client, so the number is kept here and must follow it).
 */
export const CHAT_TURN_LIMIT_SECONDS = 800;

/** Margin after the limit before a client stops waiting for a turn. */
const TURN_WAIT_MARGIN_SECONDS = 60;

/** The longest a client may keep asking about a turn it lost. */
export const RECONNECT_DEADLINE_MS =
  (CHAT_TURN_LIMIT_SECONDS + TURN_WAIT_MARGIN_SECONDS) * 1000;
