"use client";

import { type RefObject, useEffect } from "react";

import type { VoicePhase } from "./voice-dictation-types";

type UseVoiceKeyboardOptions = {
  phase: VoicePhase;
  /** There is no live stream, so finalizing can take long and be cancelled. */
  isOffline: boolean;
  /** The composer form: keys pressed inside it count, popovers elsewhere do not. */
  containerRef: RefObject<HTMLElement | null>;
  onFinish: () => void;
  onCancel: () => void;
};

/** Layers that own Esc and Enter while they are open. */
const OVERLAY_SELECTOR =
  '[role="dialog"], [role="listbox"], [role="menu"], [data-radix-popper-content-wrapper]';

/**
 * Whether a key belongs to the dictation: it was pressed on the page itself or
 * inside the composer, and not in a dialog, a listbox, a menu or a popover
 * (those close themselves with Esc and take Enter to pick an item).
 */
export const isVoiceKeyTarget = (
  target: EventTarget | null,
  container: HTMLElement | null
): boolean => {
  if (!(target instanceof Element)) {
    return false;
  }
  if (target.closest(OVERLAY_SELECTOR)) {
    return false;
  }

  return target === document.body || Boolean(container?.contains(target));
};

/**
 * Esc cancels and Enter finishes while a dictation is under way. A listener on
 * the document sees the key even though the textarea is read-only and
 * unfocused; in the capture phase it runs before a button's own handling.
 */
export const useVoiceKeyboard = ({
  phase,
  isOffline,
  containerRef,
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
      if (!isVoiceKeyTarget(event.target, containerRef.current)) {
        return;
      }
      // The cancel button is disabled while finalizing a live stream; so is Esc.
      if (event.key === "Escape" && (phase !== "finalizing" || isOffline)) {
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
  }, [phase, isOffline, containerRef, onFinish, onCancel]);
};
