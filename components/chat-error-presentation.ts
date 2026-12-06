import { NOT_FOUND_CODES } from "@/components/chat-error-messages";
import type { ChatErrorKind } from "@/components/chat-error-view";

/** Which request failed: a send (or regenerate) or the resume on mount. */
export type ChatErrorOrigin = "send" | "resume";

/**
 * - inline: a row under the last message, for a turn that failed while its
 *   user message is still in the list
 * - toast: the send was taken back (the text is in the composer again), or
 *   there is no message to attach the error to
 * - dialog: quota
 * - silent: nothing is shown (a failed resume)
 */
export type ChatErrorPresentation = "inline" | "toast" | "dialog" | "silent";

export type ChatErrorPresentationInput = {
  kind: ChatErrorKind;
  origin: ChatErrorOrigin;
  wasSendUndone: boolean;
  hasMessages: boolean;
  /** Some part of the response had arrived when the request failed. */
  hasStreamStarted: boolean;
  /** `code` of the error, when it has one. */
  code?: string;
};

export const decideErrorPresentation = ({
  kind,
  origin,
  wasSendUndone,
  hasMessages,
  hasStreamStarted,
  code,
}: ChatErrorPresentationInput): ChatErrorPresentation => {
  // A resume that found nothing, or failed before any part arrived, is not
  // the user's problem. One that replayed part of an answer and then failed
  // is: they would see half an answer and nothing else.
  if (
    origin === "resume" &&
    (!hasStreamStarted || isExpectedResumeMiss(code))
  ) {
    return "silent";
  }
  if (kind === "quota") {
    return "dialog";
  }
  if (wasSendUndone || !hasMessages) {
    return "toast";
  }
  return "inline";
};

/** A resume that found no stream: nothing is wrong, so it is not even logged. */
export const isExpectedResumeMiss = (code: string | undefined): boolean =>
  code !== undefined && NOT_FOUND_CODES.has(code);
