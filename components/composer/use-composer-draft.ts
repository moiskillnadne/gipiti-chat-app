"use client";

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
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

/**
 * Keeps the unsent text of each chat. Returns true once the restored draft has
 * been rendered: until then the composer's buttons must not animate.
 */
export const useComposerDraft = ({
  chatId,
  input,
  setInput,
  textareaRef,
  resetHeight,
}: UseComposerDraftOptions): boolean => {
  const prevChatIdRef = useRef(chatId);
  const hasMountedRef = useRef(false);
  const [hasRead, setHasRead] = useState(false);
  const [isSettled, setIsSettled] = useState(false);

  // Restore the draft on mount and when switching chats. Runs before the
  // effect below, so the draft is read before the current input overwrites it.
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (textareaRef.current) {
        const domValue = textareaRef.current.value;
        setInput(domValue || readInputDraft(chatId));
      }
      setHasRead(true);
      return;
    }

    if (prevChatIdRef.current !== chatId) {
      prevChatIdRef.current = chatId;
      setInput(readInputDraft(chatId));
      resetHeight();
    }
  }, [chatId, setInput, textareaRef, resetHeight]);

  // One render after the draft was put in.
  useEffect(() => {
    if (hasRead) {
      setIsSettled(true);
    }
  }, [hasRead]);

  // Storage only, no state update: see lib/chat/input-draft.ts for why.
  useEffect(() => {
    writeInputDraft(chatId, input);
  }, [chatId, input]);

  return isSettled;
};
