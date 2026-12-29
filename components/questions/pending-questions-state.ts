import type { UseChatHelpers } from "@ai-sdk/react";

import type { ChatMessage } from "@/lib/types";

/** The last word on the card of one message: open or closed. */
export type QuestionsChoice = { messageId: string; isOpen: boolean };

type EligibilityOptions = {
  status: UseChatHelpers<ChatMessage>["status"];
  isReadonly: boolean;
  /** A reconnect is active or the error row is shown. */
  isBusy: boolean;
};

/**
 * Whether the last answer's questions may be asked now. "error" too: the status
 * stays so after a dropped stream whose answer was recovered, and a failure the
 * user can see makes the chat busy.
 */
export const isAskingEligible = ({
  status,
  isReadonly,
  isBusy,
}: EligibilityOptions): boolean =>
  (status === "ready" || status === "error") && !(isReadonly || isBusy);

type ResolveOptions = {
  /** The message whose questions wait for an answer, if any. */
  pendingMessageId: string | null;
  choice: QuestionsChoice | null;
  /** Typed text or attached files: they keep the composer on screen. */
  hasDraft: boolean;
};

export const resolveIsOpen = ({
  pendingMessageId,
  choice,
  hasDraft,
}: ResolveOptions): boolean => {
  if (pendingMessageId === null) {
    return false;
  }
  return choice?.messageId === pendingMessageId ? choice.isOpen : !hasDraft;
};
