"use client";

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
} from "react";

import { readInputDraft, writeInputDraft } from "@/lib/chat/input-draft";

type UseComposerDraftOptions = {
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** Back to one line: another chat's draft takes the textarea. */
  resetHeight: () => void;
};

/** Keeps the unsent text of each chat. */
export const useComposerDraft = ({
  chatId,
  input,
  setInput,
  textareaRef,
  resetHeight,
}: UseComposerDraftOptions): void => {
  const prevChatIdRef = useRef(chatId);
  const hasMountedRef = useRef(false);

  // Restore the draft on mount and when switching chats. Runs before the
  // effect below, so the draft is read before the current input overwrites it.
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (textareaRef.current) {
        const domValue = textareaRef.current.value;
        setInput(domValue || readInputDraft(chatId));
      }
      return;
    }

    if (prevChatIdRef.current !== chatId) {
      prevChatIdRef.current = chatId;
      setInput(readInputDraft(chatId));
      resetHeight();
    }
  }, [chatId, setInput, textareaRef, resetHeight]);

  // Storage only, no state update: see lib/chat/input-draft.ts for why.
  useEffect(() => {
    writeInputDraft(chatId, input);
  }, [chatId, input]);
};
