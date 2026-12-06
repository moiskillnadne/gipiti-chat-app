import { isToolUIPart } from "ai";
import type { ChatMessage, TurnStopReason } from "@/lib/types";

type ChatPart = ChatMessage["parts"][number];

/** Tool states that never got a result: the call was cut off mid-flight. */
const INCOMPLETE_TOOL_STATES = new Set(["input-streaming", "input-available"]);

/** True when the message carries the "stopped by user" data part. */
export function isInterruptedMessage(message: ChatMessage): boolean {
  return message.parts.some((part) => part.type === "data-interrupted");
}

const KNOWN_STOP_REASONS: readonly TurnStopReason[] = [
  "user",
  "time_limit",
  "stalled",
];

/**
 * Why a message was interrupted. A message saved before reasons existed, or
 * with a reason this build does not know, counts as a user stop.
 */
export function getInterruptedReason(message: ChatMessage): TurnStopReason {
  const mark = message.parts.find((part) => part.type === "data-interrupted");
  const reason =
    mark?.type === "data-interrupted" ? mark.data?.reason : undefined;
  return KNOWN_STOP_REASONS.find((known) => known === reason) ?? "user";
}

const isIncompleteToolPart = (part: ChatPart): boolean =>
  isToolUIPart(part) && INCOMPLETE_TOOL_STATES.has(part.state);

/**
 * Make a message cut off by a user stop safe to persist and replay: tool calls
 * that never produced a result are dropped (providers reject dangling calls),
 * streaming text/reasoning parts are closed, and the interrupted mark is
 * appended with the stop `reason` unless the message already carries one (it
 * keeps its own reason). The cleanup always runs. Idempotent: the same object
 * comes back when there is nothing to change.
 */
export function finalizeInterruptedMessage(
  message: ChatMessage,
  reason: TurnStopReason = "user"
): ChatMessage {
  let hasChanged = false;
  const parts = message.parts
    .filter((part) => {
      const isDangling = isIncompleteToolPart(part);
      hasChanged ||= isDangling;
      return !isDangling;
    })
    .map((part): ChatPart => {
      if (
        (part.type === "text" || part.type === "reasoning") &&
        part.state === "streaming"
      ) {
        hasChanged = true;
        return { ...part, state: "done" };
      }
      return part;
    });

  // The stream may already carry the mark (a server-side stop): the cleanup
  // above still runs, the mark and its reason stay as they are.
  if (isInterruptedMessage(message)) {
    return hasChanged ? { ...message, parts } : message;
  }

  return {
    ...message,
    parts: [...parts, { type: "data-interrupted", data: { reason } }],
  };
}

/**
 * Mark the trailing assistant message as interrupted. Anything else (empty
 * list, trailing user message) is returned as-is, same reference.
 */
export function markLastAssistantInterrupted(
  messages: ChatMessage[]
): ChatMessage[] {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant") {
    return messages;
  }
  return [...messages.slice(0, -1), finalizeInterruptedMessage(last)];
}

const isGeneratingMediaPart = (part: ChatPart): boolean =>
  part.type === "data-mediaGeneration" && part.data.status === "generating";

/**
 * Close the media cards of a message that never got their terminal state: a
 * `generating` card becomes `stopped` (the user pressed Stop) or `error` (the
 * turn died without a result). Same reference when there is nothing to close.
 */
export function finalizeMediaGenerationParts(
  message: ChatMessage,
  status: "stopped" | "error"
): ChatMessage {
  if (!message.parts.some(isGeneratingMediaPart)) {
    return message;
  }

  return {
    ...message,
    parts: message.parts.map((part): ChatPart => {
      if (part.type === "data-mediaGeneration" && isGeneratingMediaPart(part)) {
        return { ...part, data: { ...part.data, status } };
      }
      return part;
    }),
  };
}

/**
 * Client-side counterpart of a user stop for any turn kind. A media turn (the
 * trailing assistant message has a media card) turns its generating cards into
 * `stopped` ones and carries no interrupted line: the card is the marker.
 * Anything else is a text turn and is marked interrupted. Decided by message
 * content, not by the selected model. A trailing non-assistant message (or an
 * empty list) is returned as-is, same reference.
 */
export function markLastAssistantStopped(
  messages: ChatMessage[]
): ChatMessage[] {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant") {
    return messages;
  }

  const isMediaTurn = last.parts.some(
    (part) => part.type === "data-mediaGeneration"
  );
  const stopped = isMediaTurn
    ? finalizeMediaGenerationParts(last, "stopped")
    : finalizeInterruptedMessage(last);
  return stopped === last ? messages : [...messages.slice(0, -1), stopped];
}
