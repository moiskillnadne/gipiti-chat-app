import type { ChatMessage } from "@/lib/types";

/** The id of the user message the turn answers: what the server is asked about. */
export const getTurnAnchorId = (
  messages: readonly ChatMessage[]
): string | null =>
  messages.findLast((message) => message.role === "user")?.id ?? null;

/**
 * The messages after the last user message (the turn's partial answer) and the
 * ones up to it. A replay is applied on top of the state, so a partial answer
 * left in place would be doubled.
 */
export const splitTurnTail = (
  messages: readonly ChatMessage[]
): { kept: ChatMessage[]; tail: ChatMessage[] } => {
  const lastUserIndex = messages.findLastIndex(
    (message) => message.role === "user"
  );
  if (lastUserIndex === -1) {
    return { kept: [...messages], tail: [] };
  }
  return {
    kept: messages.slice(0, lastUserIndex + 1),
    tail: messages.slice(lastUserIndex + 1),
  };
};

/**
 * Puts the dropped partial answer back unless the list already has a richer
 * one after the same user message, so giving up never shows less than before.
 */
export const restoreDroppedTail = (
  messages: readonly ChatMessage[],
  droppedTail: readonly ChatMessage[],
  anchorId: string | null
): ChatMessage[] => {
  if (droppedTail.length === 0 || getTurnAnchorId(messages) !== anchorId) {
    return [...messages];
  }
  const { kept, tail } = splitTurnTail(messages);
  const shouldRestore =
    tail.length === 0 || getTextLength(droppedTail) > getTextLength(tail);
  return shouldRestore ? [...kept, ...droppedTail] : [...messages];
};

/**
 * Adds the answers the server sent: one with a known id replaces that
 * message, any other is appended. Never two messages with one id.
 */
export const mergeAppendedMessages = (
  messages: readonly ChatMessage[],
  appended: readonly ChatMessage[]
): ChatMessage[] =>
  appended.reduce<ChatMessage[]>(
    (merged, message) => {
      const existingIndex = merged.findIndex(
        (candidate) => candidate.id === message.id
      );
      if (existingIndex === -1) {
        merged.push(message);
      } else {
        merged[existingIndex] = message;
      }
      return merged;
    },
    [...messages]
  );

/**
 * The message inside a `data-appendMessage` part (a JSON string). Null for
 * anything that is not an assistant message: it is skipped, never thrown on.
 */
export const parseAppendedMessage = (data: unknown): ChatMessage | null => {
  if (typeof data !== "string") {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(data);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "id" in parsed &&
      typeof parsed.id === "string" &&
      "role" in parsed &&
      parsed.role === "assistant" &&
      "parts" in parsed &&
      Array.isArray(parsed.parts)
    ) {
      return parsed as ChatMessage;
    }
  } catch {
    // Not JSON: nothing to append.
  }
  return null;
};

/** Characters of text in the messages: how much of an answer is on screen. */
export const getTextLength = (messages: readonly ChatMessage[]): number =>
  messages.reduce(
    (total, message) =>
      total +
      message.parts.reduce(
        (messageTotal, part) =>
          messageTotal + (part.type === "text" ? part.text.length : 0),
        0
      ),
    0
  );

/**
 * The partial answer to keep when a second replay drops what the first one
 * left: with the same anchor the richer one wins, so the original is not lost
 * to a replay that was cut after one chunk.
 */
export const pickRicherTail = (
  existing: { anchorId: string | null; tail: readonly ChatMessage[] },
  incoming: { anchorId: string | null; tail: readonly ChatMessage[] }
): { anchorId: string | null; tail: ChatMessage[] } => {
  const isSameTurn = existing.anchorId === incoming.anchorId;
  const keepExisting =
    isSameTurn &&
    existing.tail.length > 0 &&
    getTextLength(existing.tail) >= getTextLength(incoming.tail);
  const chosen = keepExisting ? existing : incoming;
  return { anchorId: chosen.anchorId, tail: [...chosen.tail] };
};
