import type { ChatMessage } from "@/lib/types";

export type LookupRefusalReason = "balance" | "disabled";

/**
 * Why the server did not run a search, page read, file read or a look into past
 * chats: the balance did not cover it, or the user had that search off. Null for
 * any other part, and for a call over the limit of one answer.
 */
export const getLookupRefusalReason = (
  part: ChatMessage["parts"][number]
): LookupRefusalReason | null => {
  if (
    part.type !== "tool-webSearch" &&
    part.type !== "tool-extractUrl" &&
    part.type !== "tool-readProjectFile" &&
    part.type !== "tool-searchChats" &&
    part.type !== "tool-readChat"
  ) {
    return null;
  }
  if (part.state !== "output-available") {
    return null;
  }
  const output: unknown = part.output;
  if (
    typeof output !== "object" ||
    output === null ||
    !("refusalReason" in output)
  ) {
    return null;
  }
  const { refusalReason } = output;
  return refusalReason === "balance" || refusalReason === "disabled"
    ? refusalReason
    : null;
};
