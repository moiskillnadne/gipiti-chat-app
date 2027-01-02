/**
 * The chats whose text a message stores, and taking one out of it. The database
 * does the same to stored rows in `forget-deleted-chat.ts`.
 */
import { toRecord } from "@/lib/messages/answer-steps/read-value";

const readChats = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(toRecord) : [];

/** Every chat that a search or a read stored in these parts. */
export const collectSourceChatIds = (parts: unknown): string[] => {
  const ids = new Set<string>();
  for (const part of readChats(parts)) {
    const output = toRecord(part.output);
    if (part.type === "tool-readChat" && typeof output.text === "string") {
      ids.add(String(output.chatId));
    }
    if (part.type === "tool-searchChats") {
      for (const found of readChats(output.chats)) {
        ids.add(String(found.id));
      }
    }
  }

  return [...ids];
};

/** The parts without anything read or found in the deleted chats. */
export const removeChatsFromParts = (
  parts: unknown,
  deletedIds: ReadonlySet<string>
): unknown => {
  if (!Array.isArray(parts)) {
    return parts;
  }

  return parts.map((part: unknown) => {
    const { type, output } = toRecord(part);
    const { scope, chatId, lastMessageAt, chats } = toRecord(output);
    if (type === "tool-readChat" && deletedIds.has(String(chatId))) {
      return {
        ...toRecord(part),
        output: { scope, chatId, lastMessageAt, isDeleted: true },
      };
    }
    if (type === "tool-searchChats" && Array.isArray(chats)) {
      return {
        ...toRecord(part),
        output: {
          ...toRecord(output),
          chats: readChats(chats).filter(
            ({ id }) => !deletedIds.has(String(id))
          ),
        },
      };
    }

    return part;
  });
};
