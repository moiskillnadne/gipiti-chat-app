import type { ChatMessage } from "@/lib/types";

/** True once the chat holds anything a connected service returned. */
export const hasIntegrationData = (messages: readonly ChatMessage[]): boolean =>
  messages.some((message) =>
    message.parts.some((part) => part.type === "tool-callIntegrationTool")
  );

/**
 * True once the chat holds what a search or a read of past chats returned, also
 * after a chat it came from was deleted: an answer may have retold it.
 */
export const hasPastChatData = (messages: readonly ChatMessage[]): boolean =>
  messages.some((message) =>
    message.parts.some(
      (part) =>
        (part.type === "tool-searchChats" || part.type === "tool-readChat") &&
        part.state === "output-available" &&
        // `unknown`: a stored message is not checked against the current type.
        !(part.output as { error?: unknown } | undefined)?.error
    )
  );

/** The chat holds data that must not leave through an address or a trace. */
export const hasPrivateToolData = (messages: readonly ChatMessage[]): boolean =>
  hasIntegrationData(messages) || hasPastChatData(messages);

/** The change a call proposed, while the stored answer is "awaiting". */
export const getProposedActionId = (
  part: ChatMessage["parts"][number]
): string | null => {
  if (
    part.type !== "tool-callIntegrationTool" ||
    part.state !== "output-available"
  ) {
    return null;
  }
  // `unknown`: a stored message is not checked against the current type.
  const output: unknown = part.output;

  return typeof output === "object" &&
    output !== null &&
    "actionId" in output &&
    typeof output.actionId === "string"
    ? output.actionId
    : null;
};
