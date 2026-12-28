import { getProposedActionId } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";

/**
 * Before this moment a regenerate added a second answer instead of replacing
 * the first. Users were promised that those doubled answers stay, so where a
 * question has two or more from before it, none of them is removed. A single
 * one is replaced as usual. Can be dropped once nobody regenerates such chats.
 */
export const DOUBLE_ANSWERS_KEPT_BEFORE = new Date("2026-12-28T18:00:00Z");

type StoredAnswer = {
  id: string;
  role: string;
  createdAt: Date;
  parts: unknown;
};

/**
 * A card of a change in a connected service. Without it the model forgets that
 * the change was approved and done, and proposes it again.
 */
const hasConfirmationCard = ({ parts }: StoredAnswer): boolean =>
  (parts as ChatMessage["parts"]).some(
    (part) => getProposedActionId(part) !== null
  );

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
 * The answers a re-sent message already has and may lose: the assistant
 * messages that directly follow it, when no later question does. Taken from the
 * read at the start of the turn, so the turn can never remove an answer made
 * after that. Never one with a confirmation card, nor the doubled answers of
 * the old bug (`DOUBLE_ANSWERS_KEPT_BEFORE`).
 */
export const findReplacedAnswerIds = (
  storedMessages: readonly StoredAnswer[],
  messageId: string,
  isResend: boolean
): string[] => {
  const index = storedMessages.findIndex((stored) => stored.id === messageId);
  if (!isResend || index === -1) {
    return [];
  }
  const later = storedMessages.slice(index + 1);
  if (later.some((stored) => stored.role === "user")) {
    return [];
  }
  const answers = later.filter((stored) => stored.role === "assistant");
  const isOld = ({ createdAt }: StoredAnswer): boolean =>
    createdAt < DOUBLE_ANSWERS_KEPT_BEFORE;
  const hasOldDoubles = answers.filter(isOld).length > 1;

  return answers
    .filter(
      (answer) =>
        !((hasOldDoubles && isOld(answer)) || hasConfirmationCard(answer))
    )
    .map(({ id }) => id);
};
