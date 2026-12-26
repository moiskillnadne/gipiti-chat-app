import { useState } from "react";

import type { MemoryFactDto } from "@/client/shared/api/types";

import { isSavableFactText } from "../model/fact-text";
import type { MemoryProjectId } from "../model/scope";
import { useDescribeMemoryError } from "./use-describe-memory-error";
import type { FactChange, SaveResult } from "./use-memory-actions";

/** What the editor holds until "save" is answered. */
export const useFactDraft = ({
  fact,
  projectId,
  onSave,
  onSaved,
}: {
  fact: MemoryFactDto;
  projectId: MemoryProjectId;
  onSave: (change: FactChange) => Promise<SaveResult>;
  onSaved: (result: SaveResult) => void;
}) => {
  const describeError = useDescribeMemoryError();
  const [text, setText] = useState(fact.text);
  const [target, setTarget] = useState<MemoryProjectId>(projectId);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSave = !isSaving && isSavableFactText(text);

  const save = async (): Promise<void> => {
    if (!canSave) {
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      onSaved(await onSave({ text, projectId: target }));
    } catch (failure) {
      setError(describeError(failure));
      setIsSaving(false);
    }
  };

  return {
    text,
    setText,
    target,
    setTarget,
    isSaving,
    canSave,
    error,
    save,
  };
};

export type FactDraft = ReturnType<typeof useFactDraft>;
