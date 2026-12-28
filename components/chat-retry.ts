import { getProposedActionId } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";

type RetryMessageRef = { id: string; role: string };

/**
 * Whether an answer offers «Попробовать снова». Only the last one: the request
 * always redoes the last question. Not one with a confirmation card: the model
 * would forget a change that was approved and done, and propose it again.
 */
export const canRetryAnswer = (
  message: Pick<ChatMessage, "parts">,
  isLastAssistantMessage: boolean
): boolean =>
  isLastAssistantMessage &&
  !message.parts.some((part) => getProposedActionId(part) !== null);

/**
 * Where the stored tail of a failed first try starts: the last user message, as
 * in the message editor. Deleting from it also removes a failed answer whose id
 * the client does not know (the stream failed before its `start` chunk). A
 * failed regenerate deletes nothing: its old answer is still stored. Null when
 * the chat has no user message.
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
