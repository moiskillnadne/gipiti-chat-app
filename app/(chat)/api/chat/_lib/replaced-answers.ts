import { getAskedQuestions } from "@/lib/chat/ask-user";
import { getProposedActionId } from "@/lib/messages/integration-data";
import type { ChatMessage, TurnStopReason } from "@/lib/types";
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
    getProposedActionId(part) !== null ||
    getAskedQuestions(part) !== null
  );
};

type FinishedTurn = {
  turnOutcome: TurnOutcome | undefined;
  stopReason: TurnStopReason | undefined;
  /** The low balance cut the answer: its text may be only our notice. */
  isCutByBalance: boolean;
  messages: readonly ChatMessage[];
};

/**
 * Whether a new answer takes the place of the ones its message already had:
 * only after a turn that completed, or that the user stopped, and made
 * something. Otherwise the old answer must not be lost for nothing.
 */
export const shouldReplaceAnswers = ({
  turnOutcome,
  stopReason,
  isCutByBalance,
  messages,
}: FinishedTurn): boolean => {
  const isWanted =
    turnOutcome === "completed" ||
    (turnOutcome === "aborted" && stopReason === "user");

  return (
    isWanted &&
    !isCutByBalance &&
    messages.some(
      (message) =>
        message.role === "assistant" && message.parts.some(isAnswerContent)
    )
  );
};
