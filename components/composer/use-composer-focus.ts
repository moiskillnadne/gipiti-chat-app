"use client";

import {
  type FocusEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useAfterClick } from "./use-after-click";

/** The breakpoint of `md:`, from which the composer never collapses. */
export const DESKTOP_QUERY = "(min-width: 768px)";

type FocusState = { isTextFocused: boolean; isFocusWithin: boolean };

const NO_FOCUS: FocusState = { isTextFocused: false, isFocusWithin: false };

export type ComposerFocus = {
  focus: FocusState;
  onFocus: (event: FocusEvent) => void;
  onBlur: (event: FocusEvent) => void;
  /** For a control that left after an exit animation: it sends no blur. */
  syncFocus: () => void;
};

/**
 * Where the focus is, as far as the composer's look goes. Leaving the form
 * counts only after the click that caused it.
 */
export const useComposerFocus = (
  formRef: RefObject<HTMLFormElement | null>,
  textareaRef: RefObject<HTMLTextAreaElement | null>
): ComposerFocus => {
  const [focus, setFocus] = useState<FocusState>(NO_FOCUS);
  const isLeavingRef = useRef(false);
  const { schedule, cancel } = useAfterClick();

  // Not `autoFocus`: a phone would never show the resting state. A field the
  // user already tapped before hydration has had its focus event.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (window.matchMedia(DESKTOP_QUERY).matches) {
      // Leaves alone whatever took the focus first.
      if (document.activeElement === document.body) {
        textarea?.focus();
      }
      return;
    }
    if (textarea && document.activeElement === textarea) {
      setFocus({ isTextFocused: true, isFocusWithin: true });
    }
  }, [textareaRef]);

  const syncFocus = useCallback(() => {
    if (
      !(
        isLeavingRef.current ||
        formRef.current?.contains(document.activeElement)
      )
    ) {
      setFocus((current) => (current.isFocusWithin ? NO_FOCUS : current));
    }
  }, [formRef]);

  // A focused button that is removed (the dictation row's ✕) sends no blur.
  useLayoutEffect(() => {
    if (focus.isFocusWithin) {
      syncFocus();
    }
  });

  // Portalled sheets bubble their events here too: only the form's own count.
  const onFocus = useCallback(
    (event: FocusEvent) => {
      if (formRef.current?.contains(event.target)) {
        cancel();
        isLeavingRef.current = false;
        setFocus({
          isTextFocused: event.target === textareaRef.current,
          isFocusWithin: true,
        });
      }
    },
    [cancel, formRef, textareaRef]
  );

  const onBlur = useCallback(
    (event: FocusEvent) => {
      const form = formRef.current;
      if (!form?.contains(event.target)) {
        return;
      }
      // Within the form, the focus handler above takes over at once.
      if (form.contains(event.relatedTarget)) {
        return;
      }
      isLeavingRef.current = true;
      schedule(() => {
        isLeavingRef.current = false;
        setFocus(NO_FOCUS);
      });
    },
    [formRef, schedule]
  );

  return { focus, onFocus, onBlur, syncFocus };
};
