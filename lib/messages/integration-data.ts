import type { ChatMessage } from "@/lib/types";

/** True once the chat holds anything a connected service returned. */
export const hasIntegrationData = (messages: readonly ChatMessage[]): boolean =>
  messages.some((message) =>
    message.parts.some((part) => part.type === "tool-callIntegrationTool")
  );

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
