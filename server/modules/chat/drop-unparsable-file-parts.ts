import type { UIMessage } from "ai";

/**
 * Part types for which `convertToModelMessages` (AI SDK 7) runs `new URL(part.url)`.
 * A `file` part with a `providerReference` is sent by reference and is not parsed.
 */
const URL_PARSED_PART_TYPES: ReadonlySet<string> = new Set([
  "file",
  "reasoning-file",
]);

type PartWithUrl = { type: string; url?: unknown; providerReference?: unknown };

export type DropUnparsableFilePartsResult<MessageType extends UIMessage> = {
  messages: MessageType[];
  droppedCount: number;
};

const isUrlParsable = (value: unknown): boolean => {
  if (typeof value !== "string") {
    return false;
  }
  return URL.canParse(value);
};

const isUnparsableFilePart = (part: PartWithUrl): boolean => {
  if (!URL_PARSED_PART_TYPES.has(part.type)) {
    return false;
  }
  if (part.type === "file" && part.providerReference != null) {
    return false;
  }
  return !isUrlParsable(part.url);
};

/**
 * Removes file parts whose stored `url` is not a valid URL, because the AI SDK 7
 * conversion to model messages throws a TypeError on them and the whole turn
 * would fail over one bad row in the history. Returns the same array when
 * nothing is dropped, and how many parts were removed (the caller logs it,
 * never the URLs).
 */
export const dropUnparsableFileParts = <MessageType extends UIMessage>(
  messages: MessageType[]
): DropUnparsableFilePartsResult<MessageType> => {
  let droppedCount = 0;

  const cleanedMessages = messages.map((message) => {
    const keptParts = message.parts.filter(
      (part) => !isUnparsableFilePart(part as PartWithUrl)
    );
    const removedFromMessage = message.parts.length - keptParts.length;
    if (removedFromMessage === 0) {
      return message;
    }
    droppedCount += removedFromMessage;
    return { ...message, parts: keptParts };
  });

  return droppedCount === 0
    ? { messages, droppedCount }
    : { messages: cleanedMessages, droppedCount };
};

/** Drops unparsable file parts and logs one warning with the count when any were dropped. */
export const sanitizeFilePartsForModel = <MessageType extends UIMessage>(
  messages: MessageType[],
  chatId: string
): MessageType[] => {
  const { messages: cleanedMessages, droppedCount } =
    dropUnparsableFileParts(messages);
  if (droppedCount > 0) {
    console.warn("[chat-history] dropped file parts with an unparsable url", {
      chatId,
      count: droppedCount,
    });
  }
  return cleanedMessages;
};
