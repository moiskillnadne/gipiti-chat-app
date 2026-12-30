import type { AnswerStepsMessageKey } from "@/lib/messages/answer-steps/message-keys";

export type ChatStatus = "submitted" | "streaming" | "ready" | "error";

export type Announcement = {
  key: Extract<AnswerStepsMessageKey, "a11y.preparing" | "a11y.ready"> | null;
  /** An answer is on its way and was not yet said to be ready. */
  isAwaited: boolean;
};

export const NO_ANNOUNCEMENT: Announcement = { key: null, isAwaited: false };

/**
 * What a screen reader is told after the chat's status changed: that an answer
 * is being prepared and that it is ready, once each. A chat that was only
 * loaded says nothing.
 */
export const getAnnouncement = (
  previous: Announcement,
  status: ChatStatus
): Announcement => {
  if (status === "submitted") {
    return { key: "a11y.preparing", isAwaited: previous.isAwaited };
  }
  if (status === "streaming") {
    return { key: "a11y.preparing", isAwaited: true };
  }
  if (status === "ready" && previous.isAwaited) {
    return { key: "a11y.ready", isAwaited: false };
  }
  return status === "ready" && previous.key === "a11y.ready"
    ? previous
    : NO_ANNOUNCEMENT;
};
