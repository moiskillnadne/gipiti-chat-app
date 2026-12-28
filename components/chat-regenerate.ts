import type { UseChatHelpers } from "@ai-sdk/react";

import { splitTurnTail } from "@/components/chat-reconnect-messages";
import type { ChatMessage } from "@/lib/types";

type RegenerateLiveParams = {
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  options: Parameters<UseChatHelpers<ChatMessage>["regenerate"]>[0];
  noteRemovedAnswers: (answerIds: string[], questionId?: string) => void;
  /** This question has answers that the request is going to replace. */
  onReplace: (questionId: string) => void;
};

/**
 * `regenerate()` for the whole tail: the SDK drops only the last message, and a
 * question with two stored answers would send the first one instead of itself.
 * The list is read from the chat at the moment of the call: the message editor
 * and the error row change it right before, without a render in between.
 */
export const regenerateLiveTail = ({
  setMessages,
  regenerate,
  options,
  noteRemovedAnswers,
  onReplace,
}: RegenerateLiveParams): Promise<void> => {
  let liveMessages: ChatMessage[] = [];
  setMessages((messages) => {
    liveMessages = messages;
    return messages;
  });

  const { kept, tail } = splitTurnTail(liveMessages);
  const [firstAnswer] = tail;
  const question = kept.at(-1);
  noteRemovedAnswers(
    tail.map((answer) => answer.id),
    question?.id
  );
  if (!(firstAnswer && question)) {
    return regenerate(options);
  }
  onReplace(question.id);
  return regenerate({
    ...options,
    messageId: options?.messageId ?? firstAnswer.id,
  });
};
