import type { ChatMessage } from "@/lib/types";

/**
 * The messages the turn answers from, ending with the user message, once. A
 * re-send of a stored message (a regenerate) sees only what was before it: the
 * answer it replaces, and anything later, stays out of the request. A new
 * message takes every stored message but its own row, which the read can
 * already hold.
 */
export const buildTurnHistory = (
  storedMessages: ChatMessage[],
  message: ChatMessage,
  isResend: boolean
): ChatMessage[] => {
  const index = storedMessages.findIndex((stored) => stored.id === message.id);
  if (index === -1) {
    return [...storedMessages, message];
  }
  const earlier = isResend
    ? storedMessages.slice(0, index)
    : storedMessages.filter((stored) => stored.id !== message.id);
  return [...earlier, message];
};

/**
 * The answers a re-sent message already has: the assistant messages that
 * directly follow it, up to the next user message. Taken from the read at the
 * start of the turn, so the turn can never remove an answer made after that.
 */
export const findReplacedAnswerIds = (
  storedMessages: readonly { id: string; role: string }[],
  messageId: string,
  isResend: boolean
): string[] => {
  const index = storedMessages.findIndex((stored) => stored.id === messageId);
  if (!isResend || index === -1) {
    return [];
  }
  const later = storedMessages.slice(index + 1);
  const end = later.findIndex((stored) => stored.role !== "assistant");
  return later.slice(0, end === -1 ? later.length : end).map(({ id }) => id);
};
