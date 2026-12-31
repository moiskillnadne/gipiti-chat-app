import type { ChatMessage } from "@/lib/types";

const PLACEHOLDER_TITLE_MAX_LENGTH = 80;
const TITLE_WITHOUT_TEXT = "New Chat";

/**
 * The title a new chat is stored with until the generated one replaces it: the
 * start of its first message. The server writes it, and the browser compares
 * with it to know that the generated title is still to come.
 */
export const getPlaceholderTitle = (
  parts: readonly ChatMessage["parts"][number][]
): string => {
  const firstTextPart = parts.find((part) => part.type === "text");
  return firstTextPart
    ? firstTextPart.text.substring(0, PLACEHOLDER_TITLE_MAX_LENGTH)
    : TITLE_WITHOUT_TEXT;
};
