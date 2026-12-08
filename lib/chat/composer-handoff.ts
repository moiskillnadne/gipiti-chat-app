import type { Attachment } from "@/lib/types";

/**
 * Attachments that follow the user into the chat a model switch opens. Module
 * state, so it lives as long as the tab and is gone after a reload, like the
 * attachments themselves (they are only uploaded, not saved to a chat).
 */
const stashedAttachments = new Map<string, Attachment[]>();

/** Keeps `attachments` for `chatId`; an empty list stashes nothing. */
export const stashComposerAttachments = (
  chatId: string,
  attachments: readonly Attachment[]
): void => {
  if (attachments.length === 0) {
    return;
  }
  stashedAttachments.set(chatId, [...attachments]);
};

/**
 * The stashed attachments of `chatId`. It does not remove them: React runs
 * state initialisers twice in development, so a reader that took them would
 * leave the second run empty. Call `clearComposerAttachments` from an effect.
 */
export const peekComposerAttachments = (chatId: string): Attachment[] =>
  stashedAttachments.get(chatId) ?? [];

export const clearComposerAttachments = (chatId: string): void => {
  stashedAttachments.delete(chatId);
};
