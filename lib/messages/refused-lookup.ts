import type { ChatMessage } from "@/lib/types";

export type LookupRefusalReason = "balance" | "disabled";

/**
 * Why the server did not run a search or page read: the balance did not cover
 * it, or the user had web search off. Null for any other part.
 */
export const getLookupRefusalReason = (
  part: ChatMessage["parts"][number]
): LookupRefusalReason | null => {
  if (part.type !== "tool-webSearch" && part.type !== "tool-extractUrl") {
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
