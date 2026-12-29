import { getAskedQuestions } from "@/lib/chat/ask-user";
import type { ChatMessage } from "@/lib/types";

export type MessageValidationContext = {
  modelId: string;
  stepCount: number;
  stepLimit: number;
  /** Localized text for an answer that has a reasoning part but no text. */
  emptyAnswerFallback: string;
  /** Localized text for such an answer that carries a generated file. */
  imageReadyFallback: string;
};

/**
 * Ensures assistant messages have a text part for display to users.
 *
 * When reasoning models hit step limits mid-reasoning, they may only generate
 * a reasoning part without a final text response. This validator detects that
 * case and synthesizes a minimal fallback response.
 *
 * The fallback texts come from the caller, already localized: the turn ended
 * before an answer was written, and the text says so.
 */
export const ensureMessageHasTextPart = (
  message: ChatMessage,
  context: MessageValidationContext
): ChatMessage => {
  // Only process assistant messages
  if (message.role !== "assistant") {
    return message;
  }

  // A question card is an answer by itself: the turn stops on it by design.
  if (message.parts.some((part) => getAskedQuestions(part) !== null)) {
    return message;
  }

  const hasReasoningPart = message.parts.some((p) => p.type === "reasoning");
  const hasTextPart = message.parts.some(
    (p) => p.type === "text" && p.text && p.text.trim().length > 0
  );

  // If has reasoning but no text, synthesize fallback response
  if (hasReasoningPart && !hasTextPart) {
    const hasFilePart = message.parts.some((p) => p.type === "file");

    console.warn(
      "[MESSAGE_VALIDATOR] Message missing text part after reasoning",
      {
        messageId: message.id,
        modelId: context.modelId,
        stepCount: context.stepCount,
        stepLimit: context.stepLimit,
        partTypes: message.parts.map((p) => p.type),
      }
    );

    // Context-aware fallback: use appropriate message based on content type
    const fallbackText = hasFilePart
      ? context.imageReadyFallback
      : context.emptyAnswerFallback;

    return {
      ...message,
      parts: [
        ...message.parts,
        {
          type: "text" as const,
          text: fallbackText,
        },
      ],
    };
  }

  return message;
};
