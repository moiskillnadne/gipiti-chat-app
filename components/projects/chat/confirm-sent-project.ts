type ConfirmSentProjectPorts = {
  /** The project the server holds for the chat. */
  readProjectId: () => Promise<string | null>;
  /** A move says which project the chat is in: the answer may be older. */
  hasMove: () => boolean;
  adopt: (projectId: string | null) => void;
  countStarted: () => void;
};

/**
 * Asks which project the server gave a chat it has just created: a project
 * archived or deleted meanwhile is not given, and the page must not keep
 * showing it while paid turns run without it. A failed read changes nothing.
 */
export const confirmSentProject = async ({
  readProjectId,
  hasMove,
  adopt,
  countStarted,
}: ConfirmSentProjectPorts): Promise<void> => {
  let projectId: string | null;
  try {
    projectId = await readProjectId();
  } catch {
    return;
  }
  if (!hasMove()) {
    adopt(projectId);
  }
  if (projectId) {
    countStarted();
  }
};
