"use client";

import { useEffect } from "react";

import type { VoicePhase } from "./voice-dictation-types";

type UseVoiceKeyboardOptions = {
  phase: VoicePhase;
  onFinish: () => void;
  onCancel: () => void;
};

/**
 * Esc cancels and Enter finishes, from anywhere on the page, but only while a
 * dictation is under way. A listener on the document sees the key even though
 * the textarea is read-only and unfocused; in the capture phase it runs before
 * a button's own handling.
 */
export const useVoiceKeyboard = ({
  phase,
  onFinish,
  onCancel,
}: UseVoiceKeyboardOptions): void => {
  useEffect(() => {
    if (phase === "idle") {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
        return;
      }
      // Enter on a focused button presses that button (cancel, done): leave it.
      const isOnButton =
        event.target instanceof Element && event.target.closest("button");
      const isPlainEnter =
        event.key === "Enter" &&
        !(event.shiftKey || event.ctrlKey || event.metaKey || event.altKey);
      if (isPlainEnter && !isOnButton && phase === "recording") {
        event.preventDefault();
        onFinish();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);

    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [phase, onFinish, onCancel]);
};
