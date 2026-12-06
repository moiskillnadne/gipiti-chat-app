import type { ResumeState } from "@/lib/types";
import {
  CHAT_TURN_MARGIN_MS,
  CHAT_TURN_MAX_DURATION_SECONDS,
} from "./turn-limit";

type StoredMessage = {
  id: string;
  role: string;
  createdAt: Date | string;
};

/** How long after its start a turn may still be running. */
export const TURN_MAY_RUN_FOR_MS =
  CHAT_TURN_MAX_DURATION_SECONDS * 1000 + CHAT_TURN_MARGIN_MS;

export type ResumeDecision<TMessage extends StoredMessage> = {
  state: ResumeState;
  /** The assistant answers of the running turn, in order. */
  messagesToAppend: TMessage[];
};

const findAnchorIndex = (
  storedMessages: StoredMessage[],
  afterMessageId: string
): number =>
  storedMessages.findIndex(
    (storedMessage) => storedMessage.id === afterMessageId
  );

const isLatestUserMessage = (
  storedMessages: StoredMessage[],
  anchorIndex: number
): boolean =>
  storedMessages[anchorIndex].role === "user" &&
  !storedMessages
    .slice(anchorIndex + 1)
    .some((storedMessage) => storedMessage.role === "user");

/**
 * Whether a reconnecting client that named its message may be handed the
 * chat's latest resumable stream. Only when that stream can be the anchor's
 * turn: the anchor is stored, is the chat's latest user message, and the latest
 * `Stream` row is not older than it (a regenerate re-uses an old stored message
 * and creates a newer row, so it passes). Otherwise the stream belongs to
 * another turn and the client gets the state instead.
 */
export const shouldReplayLatestStream = (
  storedMessages: StoredMessage[],
  afterMessageId: string,
  latestStreamCreatedAt: Date | null
): boolean => {
  const anchorIndex = findAnchorIndex(storedMessages, afterMessageId);
  if (anchorIndex === -1 || latestStreamCreatedAt === null) {
    return false;
  }
  if (!isLatestUserMessage(storedMessages, anchorIndex)) {
    return false;
  }
  return (
    latestStreamCreatedAt.getTime() >=
    new Date(storedMessages[anchorIndex].createdAt).getTime()
  );
};

/**
 * Tells a reconnecting client what happened to its turn when no live stream
 * could be resumed.
 *
 * - `not_stored`: the user's message is not among the chat's messages, so the
 *   POST never saved it and sending again is safe.
 * - `outdated`: it is stored but is not the chat's latest user message: the chat
 *   moved on (another tab). Whatever follows it, this client's view is stale; it
 *   reloads and never retries.
 *
 * For the latest user message:
 * - `finished`: an answer of the turn follows it.
 * - `pending`: no answer, and the turn may still run: less than the turn limit
 *   plus a margin has passed since its start.
 * - `abandoned`: no answer and that time has passed, so a retry is safe.
 *
 * The turn starts at the latest `Stream` row when that row is at or after the
 * anchor (a regenerate re-uses an old stored message and creates a newer row),
 * otherwise at the anchor's own `createdAt` (also when there is no row at all:
 * the message can be saved a moment before its stream row). An answer counts
 * only when it was created at or after that start (an interrupted answer is
 * stamped with its stop time, so it still qualifies).
 *
 * `storedMessages` must be the chat's own messages in creation order.
 */
export const decideResumeState = <TMessage extends StoredMessage>(
  storedMessages: TMessage[],
  afterMessageId: string,
  latestStreamCreatedAt: Date | null,
  now: Date
): ResumeDecision<TMessage> => {
  const anchorIndex = findAnchorIndex(storedMessages, afterMessageId);
  if (anchorIndex === -1) {
    return { state: "not_stored", messagesToAppend: [] };
  }
  if (!isLatestUserMessage(storedMessages, anchorIndex)) {
    return { state: "outdated", messagesToAppend: [] };
  }

  const anchorCreatedAt = new Date(storedMessages[anchorIndex].createdAt);
  const turnStartedAt =
    latestStreamCreatedAt !== null &&
    latestStreamCreatedAt.getTime() >= anchorCreatedAt.getTime()
      ? latestStreamCreatedAt
      : anchorCreatedAt;

  // The anchor is the latest user message, so everything after it is an answer.
  const messagesToAppend = storedMessages
    .slice(anchorIndex + 1)
    .filter(
      (answer) =>
        new Date(answer.createdAt).getTime() >= turnStartedAt.getTime()
    );
  if (messagesToAppend.length > 0) {
    return { state: "finished", messagesToAppend };
  }

  const mayStillRun =
    now.getTime() - turnStartedAt.getTime() < TURN_MAY_RUN_FOR_MS;
  return { state: mayStillRun ? "pending" : "abandoned", messagesToAppend: [] };
};
