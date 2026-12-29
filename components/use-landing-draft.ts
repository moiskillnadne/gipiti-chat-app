"use client";

import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

import { useProject } from "@/contexts/project-context";
import { readInputDraft } from "@/lib/chat/input-draft";
import { takeLandingDraft } from "@/lib/chat/landing-draft";

type UseLandingDraftOptions = {
  chatId: string;
  isNewChat: boolean;
  /** The text the address asks to prefill, which wins over the draft. */
  prefill: string | null;
  hasPrefilled: boolean;
  setInput: Dispatch<SetStateAction<string>>;
};

/**
 * Puts the text a visitor typed on the home page into the composer, without
 * sending it. Only a new chat outside a project with an empty composer takes
 * it, so a signed-in user is never surprised by it elsewhere.
 */
export const useLandingDraft = ({
  chatId,
  isNewChat,
  prefill,
  hasPrefilled,
  setInput,
}: UseLandingDraftOptions): void => {
  const { currentProjectId } = useProject();
  // Decided on the first render: the composer's effects rewrite its saved draft
  // before the one below runs, and leaving a project later must not bring the
  // text up.
  const [isWelcome] = useState(
    () => isNewChat && currentProjectId === null && !readInputDraft(chatId)
  );

  useEffect(() => {
    if (!isWelcome || hasPrefilled) {
      return;
    }
    // Taken with a `prefill` too, and dropped: the address loses the query
    // right away, so a kept draft would overwrite the prefilled text.
    const draft = takeLandingDraft();
    if (draft && !prefill) {
      // The composer may already hold what was typed before the scripts ran.
      setInput((current) => current || draft.text);
    }
  }, [isWelcome, prefill, hasPrefilled, setInput]);
};
