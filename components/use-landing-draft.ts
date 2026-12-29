"use client";

import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";

import { useModel } from "@/contexts/model-context";
import { useProject } from "@/contexts/project-context";
import { readInputDraft } from "@/lib/chat/input-draft";
import {
  dropLandingDraft,
  peekLandingDraft,
  type StoredLandingDraft,
  saveLandingDraft,
} from "@/lib/chat/landing-draft";

type UseLandingDraftOptions = {
  chatId: string;
  isNewChat: boolean;
  /** The text the address asks to prefill, which wins over the draft. */
  prefill: string | null;
  hasPrefilled: boolean;
  input: string;
  messageCount: number;
  setInput: Dispatch<SetStateAction<string>>;
};

/** The draft this chat's composer took and now keeps up to date. */
type HeldDraft = {
  draft: StoredLandingDraft;
  /** The composer shows the text. */
  isApplied: boolean;
  seenModelId: string;
};

/**
 * Puts the text a visitor typed on the home page into the composer, without
 * sending it. Only a new chat outside a project with an empty composer takes
 * it, so a signed-in user is never surprised by it elsewhere.
 *
 * The draft stays kept, following the composer, until the first message is
 * sent or the field is cleared: leaving the chat before that loses nothing.
 */
export const useLandingDraft = ({
  chatId,
  isNewChat,
  prefill,
  hasPrefilled,
  input,
  messageCount,
  setInput,
}: UseLandingDraftOptions): void => {
  const { currentProjectId } = useProject();
  const { currentModelId, suggestModel } = useModel();
  const heldRef = useRef<HeldDraft | null>(null);
  const currentModelIdRef = useRef(currentModelId);
  currentModelIdRef.current = currentModelId;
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
    if (prefill) {
      // Dropped: the address loses the query right away, so a kept draft would
      // overwrite the prefilled text.
      dropLandingDraft();
      return;
    }
    const draft = peekLandingDraft();
    if (!draft) {
      return;
    }
    heldRef.current = {
      draft,
      isApplied: false,
      seenModelId: currentModelIdRef.current,
    };
    // The composer may already hold what was typed before the scripts ran.
    setInput((current) => current || draft.text);
  }, [isWelcome, prefill, hasPrefilled, setInput]);

  useEffect(() => {
    if (isNewChat && messageCount > 0) {
      heldRef.current = null;
      dropLandingDraft();
      return;
    }
    const held = heldRef.current;
    if (!held) {
      return;
    }
    if (!held.isApplied) {
      if (input !== held.draft.text) {
        return;
      }
      held.isApplied = true;
      if (held.draft.modelId) {
        suggestModel(held.draft.modelId);
      }
      return;
    }
    // Cleared by the user, or by the send.
    if (!input) {
      heldRef.current = null;
      dropLandingDraft();
      return;
    }
    // A model the user picks here goes with the text.
    if (currentModelId !== held.seenModelId) {
      held.seenModelId = currentModelId;
      held.draft = { ...held.draft, modelId: currentModelId };
    }
    saveLandingDraft(
      { text: input, modelId: held.draft.modelId },
      held.draft.savedAt
    );
  }, [isNewChat, messageCount, input, currentModelId, suggestModel]);
};
