import type { ChatMessage } from "@/lib/types";

/** A search or page read the server did not run for lack of balance. */
export const isRefusedLookup = (
  part: ChatMessage["parts"][number]
): boolean => {
  if (part.type !== "tool-webSearch" && part.type !== "tool-extractUrl") {
    return false;
  }
  if (part.state !== "output-available") {
    return false;
  }
  const output: unknown = part.output;
  return (
    typeof output === "object" &&
    output !== null &&
    "refusalReason" in output &&
    output.refusalReason === "balance"
  );
};
