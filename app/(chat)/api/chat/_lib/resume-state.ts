import type { ResumeState } from "@/lib/types";

type StoredMessage = {
  id: string;
  role: string;
  createdAt: Date | string;
};

export type ResumeDecision<TMessage extends StoredMessage> = {
  state: ResumeState;
  /** The assistant answers of the running turn, in order. */
  messagesToAppend: TMessage[];
};

/**
 * Tells a reconnecting client what happened to its turn when no live stream
 * could be resumed.
 *
 * - `not_stored`: the user's message is not among the chat's messages, so the
 *   POST never saved it and sending again is safe.
 * - `finished`: it is stored and an answer of the LATEST turn follows it.
 * - `pending`: it is stored and no such answer exists (the turn still runs
 *   without a resumable stream, or died).
 *
 * The answers are the assistant messages right after the anchor, up to the
 * first message that is not an assistant's (the next user turn). A regenerate
 * re-sends a stored user message and leaves the previous answer after it, so an
 * answer counts only when it was created at or after `latestTurnStartedAt` (the
 * newest `Stream` row; an interrupted answer is stamped with its stop time, so
 * it still qualifies). Without a stream row (`null`) every such answer counts.
 *
 * `storedMessages` must be the chat's own messages in creation order.
 */
export const decideResumeState = <TMessage extends StoredMessage>(
  storedMessages: TMessage[],
  afterMessageId: string,
  latestTurnStartedAt: Date | null
): ResumeDecision<TMessage> => {
  const anchorIndex = storedMessages.findIndex(
    (storedMessage) => storedMessage.id === afterMessageId
  );
  if (anchorIndex === -1) {
    return { state: "not_stored", messagesToAppend: [] };
  }

  const following = storedMessages.slice(anchorIndex + 1);
  const firstNonAssistantIndex = following.findIndex(
    (storedMessage) => storedMessage.role !== "assistant"
  );
  const answers =
    firstNonAssistantIndex === -1
      ? following
      : following.slice(0, firstNonAssistantIndex);

  const messagesToAppend = answers.filter(
    (answer) =>
      latestTurnStartedAt === null ||
      new Date(answer.createdAt).getTime() >= latestTurnStartedAt.getTime()
  );
  if (messagesToAppend.length === 0) {
    return { state: "pending", messagesToAppend: [] };
  }

  return { state: "finished", messagesToAppend };
};
