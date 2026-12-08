type RetryMessageRef = { id: string; role: string };

/**
 * Where the stored tail of a failed turn starts: the last user message, as in
 * the message editor. The server builds the history from the stored messages
 * plus the incoming one, so a user message that stays stored would be in it
 * twice, and a failed answer is only found by an id the client and server
 * agree on, which they do not when the stream failed before its `start` chunk.
 * Null when the chat has no user message.
 */
export const getRetryDeleteFromId = (
  messages: readonly RetryMessageRef[]
): string | null =>
  messages.findLast((message) => message.role === "user")?.id ?? null;

/**
 * The messages up to and including the one with `messageId`. That user message
 * stays in the list so `regenerate()` sends it again (removing it would
 * regenerate the previous answer). An unknown id keeps everything.
 */
export const keepMessagesThrough = <T extends { id: string }>(
  messages: readonly T[],
  messageId: string
): T[] => {
  const index = messages.findIndex((message) => message.id === messageId);
  return index === -1 ? [...messages] : messages.slice(0, index + 1);
};

export type RetryStateSnapshot = {
  status: string;
  lastMessageId: string | undefined;
};

/**
 * After the awaited DELETE of a retry: go on only if the chat is still in the
 * failed state it was in when the click was handled. The composer is open
 * meanwhile, so a send in between would be truncated and run beside the retry.
 * A chat that never got an answer (the reconnect gave up) is `ready`, not
 * `error`: the state must be the same one, and a resting one.
 */
export const isRetryStillValid = (
  before: RetryStateSnapshot,
  now: RetryStateSnapshot
): boolean =>
  (now.status === "error" || now.status === "ready") &&
  now.status === before.status &&
  now.lastMessageId === before.lastMessageId;
