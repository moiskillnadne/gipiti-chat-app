import { getProposedActionId } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";
import type { TurnOutcome } from "./turn-lifecycle";

type Part = ChatMessage["parts"][number];

/** A file made by a `generate*` tool: its result names it in a `…Url` field. */
const hasGeneratedFile = (part: Part): boolean => {
  if (
    !(part.type.startsWith("tool-generate") && "output" in part) ||
    typeof part.output !== "object" ||
    part.output === null
  ) {
    return false;
  }
  return Object.entries(part.output).some(
    ([key, value]) =>
      key.endsWith("Url") && typeof value === "string" && value !== ""
  );
};

/** True for a part the user can read, open or act on. */
const isAnswerContent = (part: Part): boolean => {
  if (part.type === "text") {
    return part.text.trim() !== "";
  }
  if (part.type === "data-mediaGeneration") {
    return part.data.status === "done";
  }
  return (
    part.type === "file" ||
    hasGeneratedFile(part) ||
    getProposedActionId(part) !== null
  );
};

/**
 * Whether a new answer takes the place of the ones its message already had.
 * Not after a failed turn, and not for an empty one (stopped before any text, a
 * media card that is not done): the old answer must not be lost for nothing.
 */
export const shouldReplaceAnswers = (
  turnOutcome: TurnOutcome | undefined,
  messages: readonly ChatMessage[]
): boolean =>
  turnOutcome !== "errored" &&
  messages.some(
    (message) =>
      message.role === "assistant" && message.parts.some(isAnswerContent)
  );
