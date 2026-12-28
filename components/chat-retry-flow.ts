import {
  isRetryStillValid,
  type RetryStateSnapshot,
} from "@/components/chat-retry";

export type RetryOutcome =
  | "started"
  | "nothing_to_retry"
  | "delete_failed"
  | "stale";

export type RetryFlowDeps = {
  /** Last user message of the failed turn; null when there is none. */
  deleteFromId: string | null;
  /** A failed regenerate: what is stored stays. */
  shouldKeepStoredTail?: boolean;
  before: RetryStateSnapshot;
  getNow: () => RetryStateSnapshot;
  deleteStoredTail: (messageId: string) => Promise<void>;
  /** A delete error that means "nothing stored", so the retry goes on. */
  isNothingToDelete: (error: unknown) => boolean;
  onDeleteFailed: (error: unknown) => void;
  keepMessagesThrough: (messageId: string) => void;
  /** Drop the error row and send the user message again. */
  start: () => void;
};

/**
 * The order of a retry: delete the stored tail, check the chat is still in the
 * failed state, trim the list, send again. After a failed regenerate nothing is
 * deleted or trimmed here. A failed delete (other than "nothing there") stops
 * it before anything changes.
 */
export const runRetryFlow = async ({
  deleteFromId,
  shouldKeepStoredTail = false,
  before,
  getNow,
  deleteStoredTail,
  isNothingToDelete,
  onDeleteFailed,
  keepMessagesThrough,
  start,
}: RetryFlowDeps): Promise<RetryOutcome> => {
  if (!deleteFromId) {
    return "nothing_to_retry";
  }

  if (!shouldKeepStoredTail) {
    try {
      await deleteStoredTail(deleteFromId);
    } catch (error) {
      if (!isNothingToDelete(error)) {
        onDeleteFailed(error);
        return "delete_failed";
      }
    }
  }

  if (!isRetryStillValid(before, getNow())) {
    return "stale";
  }

  // With the stored tail kept, the list is left too: the regenerate cuts it
  // itself, and notes the answers it takes off.
  if (!shouldKeepStoredTail) {
    keepMessagesThrough(deleteFromId);
  }
  start();
  return "started";
};
