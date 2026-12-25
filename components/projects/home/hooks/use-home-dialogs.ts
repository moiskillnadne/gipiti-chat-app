import { type RefObject, useCallback, useRef, useState } from "react";

export type HomeDialog = "edit" | "delete" | "instructions" | "files" | "chats";

type HomeDialogs = {
  dialog: HomeDialog | null;
  /** Where the focus goes back to when the open dialog closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
  openDialog: (next: HomeDialog, returnFocusTo: HTMLElement | null) => void;
  closeDialog: () => void;
};

/** The one dialog of the project page that is open, if any. */
export const useHomeDialogs = (): HomeDialogs => {
  const [dialog, setDialog] = useState<HomeDialog | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const openDialog = useCallback(
    (next: HomeDialog, returnFocusTo: HTMLElement | null): void => {
      returnFocusRef.current = returnFocusTo;
      setDialog(next);
    },
    []
  );
  const closeDialog = useCallback((): void => setDialog(null), []);

  return { dialog, returnFocusRef, openDialog, closeDialog };
};
