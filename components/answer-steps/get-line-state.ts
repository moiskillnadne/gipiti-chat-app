import type { AnswerOutcome } from "@/lib/messages/answer-steps/answer-outcome";
import type { AnswerStepsMessage } from "@/lib/messages/answer-steps/message-keys";
import {
  getLiveText,
  STILL_THINKING_MESSAGE,
  THINKING_MESSAGE,
} from "@/lib/messages/answer-steps/step-live-text";
import type { AnswerSite, AnswerStep } from "@/lib/messages/answer-steps/types";
import { isHiddenDocumentResult } from "@/lib/messages/hidden-document-result";
import { getProposedActionId } from "@/lib/messages/integration-data";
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

export type LineWorkInput = {
  parts: ChatMessage["parts"];
  /** The parts of the message's `run-group`. */
  runParts: ChatMessage["parts"];
  /** The message is being received right now. */
  isLoading: boolean;
};

/**
 * Whether the line says what the model is doing: the message is being received
 * and its last meaningful part is neither answer text nor a card at work.
 */
export const getIsLineWorking = ({
  parts,
  runParts,
  isLoading,
}: LineWorkInput): boolean => {
  if (!isLoading) {
    return false;
  }
  const steps = new Set(runParts);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const meaning = getPartMeaning(parts[index], steps);
    if (meaning) {
      // After a finished card the model is at it again, but a line that was not
      // there does not come back above the card.
      return (
        meaning === "step" || (meaning === "finished-card" && steps.size > 0)
      );
    }
  }
  return true;
};

/** Changes whenever there is news from the model. */
export const getNewsKey = (steps: readonly AnswerStep[]): string =>
  steps
    .map((step) => {
      const size = step.kind === "thought" ? step.text.length : 0;
      return `${step.key}:${step.status}:${size}`;
    })
    .join("|");

export type LineView = {
  /** Equal views swap nothing. */
  key: string;
  message: AnswerStepsMessage;
  isWorking: boolean;
  isWarning: boolean;
  /** The second line. */
  warning: AnswerStepsMessage | null;
  sites: AnswerSite[];
};

export type LineViewInput = {
  steps: readonly AnswerStep[];
  outcome: AnswerOutcome | null;
  isWorking: boolean;
  /** No news for a while. */
  isQuiet: boolean;
};

const toKey = ({ key, values }: AnswerStepsMessage): string =>
  `${key}:${Object.values(values ?? {}).join(":")}`;

/** What the line shows; null when there is no line. */
export const getLineView = ({
  steps,
  outcome,
  isWorking,
  isQuiet,
}: LineViewInput): LineView | null => {
  if (isWorking) {
    const live = getLiveText(steps);
    const message =
      isQuiet && live.key === THINKING_MESSAGE.key
        ? STILL_THINKING_MESSAGE
        : live;
    return {
      key: toKey(message),
      message,
      isWorking,
      isWarning: false,
      warning: null,
      sites: [],
    };
  }
  if (!outcome) {
    return null;
  }
  return {
    key: toKey(outcome.message),
    message: outcome.message,
    isWorking,
    isWarning: outcome.tone === "warning",
    warning: outcome.warning,
    sites: outcome.sites,
  };
};

/** What the line says before there is anything to say it about. */
export const getEmptyLineView = (isQuiet: boolean): LineView => {
  const message = isQuiet ? STILL_THINKING_MESSAGE : THINKING_MESSAGE;

  return {
    key: toKey(message),
    message,
    isWorking: true,
    isWarning: false,
    warning: null,
    sites: [],
  };
};
