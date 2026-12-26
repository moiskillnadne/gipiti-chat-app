type NoticeState = {
  usageCount: number;
  isArchived: boolean;
  /** How many chats the project has; `undefined` until the list is read. */
  chatCount: number | undefined;
  /** `undefined` until the browser's storage is read. */
  isDismissed: boolean | undefined;
};

/**
 * Whether to say that earlier chats of a project used before are not linked to
 * it: only a project that was used and shows no chat.
 */
export const shouldShowEarlierChatsNotice = ({
  usageCount,
  isArchived,
  chatCount,
  isDismissed,
}: NoticeState): boolean =>
  usageCount > 0 && !isArchived && chatCount === 0 && isDismissed === false;
