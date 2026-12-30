import type { AnswerStepsMessageKey } from "@/lib/messages/answer-steps/message-keys";

export type ChatStatus = "submitted" | "streaming" | "ready" | "error";

export type Announcement = {
  key: Extract<AnswerStepsMessageKey, "a11y.preparing" | "a11y.ready"> | null;
  /** An answer is on its way and was not yet said to be ready. */
  isAwaited: boolean;
};

export const NO_ANNOUNCEMENT: Announcement = { key: null, isAwaited: false };

export type TurnState = {
  status: ChatStatus;
  /** The connection was lost and is being recovered. */
  isReconnecting: boolean;
  /** The turn failed or was stopped. */
  isBroken: boolean;
};

/**
 * What a screen reader is told after the chat's turn changed: that an answer is
 * being prepared and that it is ready, once each. A chat that was only loaded
 * says nothing, and neither does an answer that did not get to its end.
 */
export const getAnnouncement = (
  previous: Announcement,
  { status, isReconnecting, isBroken }: TurnState
): Announcement => {
  // The answer may still arrive: the notice on screen speaks for now.
  if (isReconnecting) {
    return {
      key: null,
      isAwaited: previous.isAwaited || status === "streaming",
    };
  }
  if (status === "submitted") {
    return { key: "a11y.preparing", isAwaited: previous.isAwaited };
  }
  if (status === "streaming") {
    return { key: "a11y.preparing", isAwaited: true };
  }
  if (status === "error" || isBroken) {
    return NO_ANNOUNCEMENT;
  }
  if (previous.isAwaited) {
    return { key: "a11y.ready", isAwaited: false };
  }
  return previous.key === "a11y.ready" ? previous : NO_ANNOUNCEMENT;
};
