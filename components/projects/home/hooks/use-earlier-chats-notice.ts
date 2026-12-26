import { useEffect, useState } from "react";

const noticeKey = (projectId: string): string =>
  `project-earlier-chats-notice:${projectId}`;

type EarlierChatsNotice = {
  /** `undefined` until the storage is read. */
  isDismissed: boolean | undefined;
  dismiss: () => void;
};

/** Whether the one-time notice of a project was closed, kept in the browser. */
export const useEarlierChatsNotice = (
  projectId: string
): EarlierChatsNotice => {
  const [isDismissed, setIsDismissed] = useState<boolean>();

  useEffect(() => {
    try {
      setIsDismissed(
        window.localStorage.getItem(noticeKey(projectId)) !== null
      );
    } catch {
      setIsDismissed(false);
    }
  }, [projectId]);

  return {
    isDismissed,
    dismiss: () => {
      setIsDismissed(true);
      try {
        window.localStorage.setItem(noticeKey(projectId), "1");
      } catch {
        // Storage blocked: the notice comes back on the next visit.
      }
    },
  };
};
