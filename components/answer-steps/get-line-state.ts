import { isHiddenDocumentResult } from "@/lib/messages/hidden-document-result";
import { getProposedActionId } from "@/lib/messages/integration-data";
import { isInterruptedMessage } from "@/lib/messages/interrupted";
import type { ChatMessage } from "@/lib/types";

type MessagePart = ChatMessage["parts"][number];

/**
 * - `answer`: the model writes to the user.
 * - `step`: a thought or a step of the line.
 * - `finished-card`: a tool's own card with its result.
 * - `card`: a card that works or waits by itself.
 */
type PartMeaning = "answer" | "step" | "finished-card" | "card";

const FINISHED_STATES: ReadonlySet<string> = new Set([
  "output-available",
  "output-error",
  "output-denied",
]);

const MEDIA_PART_TYPES: ReadonlySet<string> = new Set([
  "data-mediaGeneration",
  "data-imageGenerationFinish",
  "data-videoGenerationFinish",
]);

const getPartMeaning = (
  part: MessagePart,
  runParts: ReadonlySet<MessagePart>
): PartMeaning | null => {
  if (part.type === "text") {
    return part.text.trim() ? "answer" : null;
  }
  if (part.type === "file") {
    return "answer";
  }
  if (runParts.has(part)) {
    return "step";
  }
  if (MEDIA_PART_TYPES.has(part.type)) {
    return "card";
  }
  if (!(part.type.startsWith("tool-") && "state" in part)) {
    return null;
  }
  if (isHiddenDocumentResult(part)) {
    return null;
  }
  const isWaiting =
    part.type === "tool-askUser" || getProposedActionId(part) !== null;
  return !isWaiting && FINISHED_STATES.has(String(part.state))
    ? "finished-card"
    : "card";
};

export type LineActivityInput = {
  parts: ChatMessage["parts"];
  /** The parts of the message's `run-group`. */
  runParts: ChatMessage["parts"];
  /** The message is being received right now. */
  isLoading: boolean;
};

/**
 * What the message is at, by its last meaningful part:
 * - `working`: the model thinks or is at a step;
 * - `answering`: it writes the answer;
 * - `card`: a tool's card works or waits by itself;
 * - `over`: the message is no longer received.
 */
export type LineActivity = "working" | "answering" | "card" | "over";

export const getLineActivity = ({
  parts,
  runParts,
  isLoading,
}: LineActivityInput): LineActivity => {
  if (!isLoading) {
    return "over";
  }
  const steps = new Set(runParts);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const meaning = getPartMeaning(parts[index], steps);
    if (meaning === "answer") {
      return "answering";
    }
    if (meaning === "step") {
      return "working";
    }
    // After a finished card the model is at it again, but a line that was not
    // there does not come back beside the card.
    if (meaning) {
      return meaning === "finished-card" && steps.size > 0 ? "working" : "card";
    }
  }
  return "working";
};

/**
 * Whether the answer of a message that is no longer received got to its end:
 * not stopped, and no picture or video left without a result.
 */
export const getHasAnswerArrived = (message: ChatMessage): boolean =>
  !(
    isInterruptedMessage(message) ||
    message.parts.some(
      (part) =>
        part.type === "data-mediaGeneration" && part.data.status !== "done"
    )
  );

/** What the window says under the steps to who watched them. */
export type AnswerState = "writing" | "ready" | null;

export type AnswerStateInput = {
  activity: LineActivity;
  /** The answer text has gone on long enough, see `ANSWER_SETTLE_MS`. */
  isSettled: boolean;
  /** The turn ended as it should. */
  isFinished: boolean;
};

export const getAnswerState = ({
  activity,
  isSettled,
  isFinished,
}: AnswerStateInput): AnswerState => {
  if (activity === "answering") {
    return isSettled ? "writing" : null;
  }
  return activity === "over" && isFinished ? "ready" : null;
};
