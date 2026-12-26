import { type RefObject, useCallback, useRef, useState } from "react";

import type { ProjectDto } from "@/client/shared/api/types";

import type { ProjectTemplateChoice } from "../model/templates";

export type ProjectDialog =
  | { kind: "create"; template: ProjectTemplateChoice }
  | { kind: "edit" | "delete"; project: ProjectDto };

type ProjectDialogs = {
  dialog: ProjectDialog | null;
  /** Where the focus goes back to when the open dialog closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
  openDialog: (next: ProjectDialog, returnFocusTo: HTMLElement | null) => void;
  closeDialog: () => void;
};

/** The one dialog of the section that is open, if any. */
export const useProjectDialogs = (): ProjectDialogs => {
  const [dialog, setDialog] = useState<ProjectDialog | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const openDialog = useCallback(
    (next: ProjectDialog, returnFocusTo: HTMLElement | null): void => {
      returnFocusRef.current = returnFocusTo;
      setDialog(next);
    },
    []
  );
  const closeDialog = useCallback((): void => setDialog(null), []);

  return { dialog, returnFocusRef, openDialog, closeDialog };
};
