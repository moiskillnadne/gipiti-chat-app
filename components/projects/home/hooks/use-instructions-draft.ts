import { useState } from "react";

const draftKey = (projectId: string): string =>
  `project-instructions-draft:${projectId}`;

const readDraft = (projectId: string): string | null => {
  try {
    return window.sessionStorage.getItem(draftKey(projectId));
  } catch {
    return null;
  }
};

const writeDraft = (projectId: string, draft: string | null): void => {
  try {
    if (draft === null) {
      window.sessionStorage.removeItem(draftKey(projectId));
    } else {
      window.sessionStorage.setItem(draftKey(projectId), draft);
    }
  } catch {
    // Storage blocked: the draft lives only while the dialog is open.
  }
};

export type InstructionsDraft = {
  text: string;
  /** The dialog opened on text that was typed before and not saved. */
  isRestored: boolean;
  setText: (text: string) => void;
  /** Forgets the unsaved text: the saved one shows again. */
  discard: () => void;
};

/**
 * The text of the instructions dialog. Whatever is typed is kept for the tab
 * until it is saved or given up, so a stray tap outside loses nothing.
 */
export const useInstructionsDraft = (
  projectId: string,
  saved: string
): InstructionsDraft => {
  const [draft, setDraft] = useState(() => readDraft(projectId));
  const [isRestored, setIsRestored] = useState(
    () => draft !== null && draft !== saved
  );

  return {
    text: draft ?? saved,
    isRestored,
    setText: (text) => {
      setDraft(text);
      writeDraft(projectId, text === saved ? null : text);
    },
    discard: () => {
      setDraft(null);
      setIsRestored(false);
      writeDraft(projectId, null);
    },
  };
};
