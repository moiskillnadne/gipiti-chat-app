import { useState } from "react";

import type { MemoryFactDto, ProjectDto } from "@/client/shared/api/types";

import { isSavableFactText } from "../model/fact-text";
import type { MemoryProjectId } from "../model/scope";
import { useDescribeMemoryError } from "./use-describe-memory-error";
import type { FactChange, SaveResult } from "./use-memory-actions";

/** What the editor holds until "save" is answered. */
export const useFactDraft = ({
  fact,
  projectId,
  projects,
  onSave,
  onSaved,
}: {
  fact: MemoryFactDto;
  projectId: MemoryProjectId;
  projects: ProjectDto[];
  onSave: (change: FactChange) => Promise<SaveResult>;
  onSaved: (result: SaveResult) => void;
}) => {
  const describeError = useDescribeMemoryError();
  const [text, setText] = useState(fact.text);
  const [isForAccount, setIsForAccount] = useState(projectId === null);
  // Kept while "all chats" is chosen, so that going back finds it again.
  const [chosenId, setChosenId] = useState(
    () => projectId ?? projects[0]?.id ?? null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A chosen project that was deleted meanwhile is no choice.
  const chosenProjectId = projects.some(({ id }) => id === chosenId)
    ? chosenId
    : null;
  const canSave =
    !isSaving &&
    isSavableFactText(text) &&
    (isForAccount || chosenProjectId !== null);

  const save = async (): Promise<void> => {
    if (!canSave) {
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const result = await onSave({
        text,
        projectId: isForAccount ? null : chosenProjectId,
      });
      // The editor closes, unless the fact turned out to be gone.
      if (result === "gone") {
        setIsSaving(false);
      }
      onSaved(result);
    } catch (failure) {
      setError(describeError(failure));
      setIsSaving(false);
    }
  };

  return {
    text,
    setText,
    isForAccount,
    setIsForAccount,
    chosenProjectId,
    setChosenId,
    isSaving,
    canSave,
    error,
    save,
  };
};

export type FactDraft = ReturnType<typeof useFactDraft>;
