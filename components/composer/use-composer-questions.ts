"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";

import type { OutgoingMessage } from "@/components/chat-send-recovery";
import { useChatSession } from "@/components/projects/chat/chat-session-context";
import type {
  ComposerBlock,
  ComposerQuestions,
} from "@/components/questions/questions-types";

import { DESKTOP_QUERY } from "./use-composer-focus";
import { fitTextareaToContent } from "./voice/voice-textarea";

type UseComposerQuestionsOptions = {
  chatId: string;
  questions: ComposerQuestions | null;
  /** Something in the composer must stay on screen. */
  block: ComposerBlock;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  sendMessage: (message: OutgoingMessage) => Promise<void>;
};

export const getQuestionsBlock = ({
  isWorking,
  isBriefly,
}: {
  isWorking: boolean;
  isBriefly: boolean;
}): ComposerBlock => {
  if (isWorking) {
    return "work";
  }
  return isBriefly ? "menu" : "none";
};

type UseComposerQuestions = {
  /** The card to show in the composer's place, if any. */
  shownQuestions: ComposerQuestions | null;
  /** Sends the answers; the composer's own draft is left alone. */
  submitAnswers: (text: string) => void;
  dismissQuestions: () => void;
};

export const useComposerQuestions = ({
  chatId,
  questions,
  block,
  textareaRef,
  sendMessage,
}: UseComposerQuestionsOptions): UseComposerQuestions => {
  const { showChatAddress } = useChatSession();
  const shownQuestions =
    questions?.isOpen && block === "none" ? questions : null;
  const isShown = shownQuestions !== null;
  const wasShownRef = useRef(false);
  const shouldFocusTextRef = useRef(false);

  const onBlockChange = questions?.onBlockChange;
  useLayoutEffect(() => {
    onBlockChange?.(block);
    return () => onBlockChange?.("none");
  }, [block, onBlockChange]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (isShown || !wasShownRef.current || !textarea) {
      wasShownRef.current = isShown;
      return;
    }
    wasShownRef.current = false;
    // A hidden field measures nothing: size it now that it is back.
    fitTextareaToContent(textarea);
    if (
      shouldFocusTextRef.current &&
      window.matchMedia(DESKTOP_QUERY).matches
    ) {
      textarea.focus({ preventScroll: true });
    }
    shouldFocusTextRef.current = false;
  }, [isShown, textareaRef]);

  return {
    shownQuestions,
    submitAnswers: (text) => {
      showChatAddress(chatId);
      questions?.onSubmitted();
      sendMessage({ role: "user", parts: [{ type: "text", text }] });
    },
    dismissQuestions: () => {
      shouldFocusTextRef.current = true;
      questions?.onDismiss();
    },
  };
};
