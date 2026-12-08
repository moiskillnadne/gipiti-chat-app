import type { ChatErrorKind } from "@/components/chat-error-view";

/**
 * - inline: a row under the last message, for a turn that failed while its
 *   user message is still in the list
 * - toast: the send was taken back (the text is in the composer again), or
 *   there is no message to attach the error to
 * - dialog: quota
 */
export type ChatErrorPresentation = "inline" | "toast" | "dialog";

export type ChatErrorPresentationInput = {
  kind: ChatErrorKind;
  wasSendUndone: boolean;
  hasMessages: boolean;
};

export const decideErrorPresentation = ({
  kind,
  wasSendUndone,
  hasMessages,
}: ChatErrorPresentationInput): ChatErrorPresentation => {
  if (kind === "quota") {
    return "dialog";
  }
  if (wasSendUndone || !hasMessages) {
    return "toast";
  }
  return "inline";
};
