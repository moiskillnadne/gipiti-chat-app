"use client";

import {
  type FocusEvent,
  type MouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";

import { getIsComposerExpanded } from "@/lib/chat/composer-expansion";

/** The breakpoint of `md:`, from which the composer never collapses. */
const DESKTOP_QUERY = "(min-width: 768px)";
/** Safari draws the caret at its old place until the transform ends. */
const CARET_HIDDEN_MS = 340;

type UseComposerExpansionOptions = {
  formRef: RefObject<HTMLFormElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  hasText: boolean;
  hasFiles: boolean;
  isDictating: boolean;
  isOverlayOpen: boolean;
  /** Off until the restored draft is on screen, and on desktop. */
  isAnimated: boolean;
};

export type ComposerExpansion = {
  isExpanded: boolean;
  /** The field is growing or shrinking: no caret meanwhile. */
  isMoving: boolean;
  onFocus: (event: FocusEvent) => void;
  onBlur: (event: FocusEvent) => void;
  /** Keeps the focus, and the keyboard, on the text. */
  onMouseDown: (event: MouseEvent) => void;
};

type FocusState = { isTextFocused: boolean; isFocusWithin: boolean };

const NO_FOCUS: FocusState = { isTextFocused: false, isFocusWithin: false };

/**
 * Feeds `getIsComposerExpanded` from the form. The look is CSS (`max-md:` and
 * `data-expanded`), so none of this changes anything from 768 px.
 */
export const useComposerExpansion = ({
  formRef,
  textareaRef,
  hasText,
  hasFiles,
  isDictating,
  isOverlayOpen,
  isAnimated,
}: UseComposerExpansionOptions): ComposerExpansion => {
  const [focus, setFocus] = useState<FocusState>(NO_FOCUS);
  const [wasExpanded, setWasExpanded] = useState(false);
  const isExpanded = getIsComposerExpanded(wasExpanded, {
    ...focus,
    isOverlayOpen,
    hasText,
    hasFiles,
    isDictating,
  });
  if (isExpanded !== wasExpanded) {
    setWasExpanded(isExpanded);
  }

  // Not `autoFocus`: a phone would never show the resting state. A field the
  // user already tapped before hydration has had its focus event.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (window.matchMedia(DESKTOP_QUERY).matches) {
      textarea?.focus();
      return;
    }
    if (textarea && document.activeElement === textarea) {
      setFocus({ isTextFocused: true, isFocusWithin: true });
    }
  }, [textareaRef]);

  // A focused button that is removed (the dictation row's ✕) sends no blur.
  useLayoutEffect(() => {
    if (
      focus.isFocusWithin &&
      !formRef.current?.contains(document.activeElement)
    ) {
      setFocus(NO_FOCUS);
    }
  });

  const [isMoving, setIsMoving] = useState(false);
  const [shownState, setShownState] = useState(isExpanded);
  if (shownState !== isExpanded) {
    setShownState(isExpanded);
    setIsMoving(isAnimated);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change of state restarts the wait
  useEffect(() => {
    if (!isMoving) {
      return;
    }
    const timer = window.setTimeout(() => setIsMoving(false), CARET_HIDDEN_MS);
    return () => window.clearTimeout(timer);
  }, [isMoving, isExpanded]);

  // Portalled sheets bubble their events here too: only the form's own count.
  const onFocus = useCallback(
    (event: FocusEvent) => {
      if (formRef.current?.contains(event.target)) {
        setFocus({
          isTextFocused: event.target === textareaRef.current,
          isFocusWithin: true,
        });
      }
    },
    [formRef, textareaRef]
  );

  const onBlur = useCallback(
    (event: FocusEvent) => {
      const form = formRef.current;
      if (!form?.contains(event.target)) {
        return;
      }
      const next = event.relatedTarget;
      setFocus({
        isTextFocused: next !== null && next === textareaRef.current,
        isFocusWithin: form.contains(next),
      });
    },
    [formRef, textareaRef]
  );

  // On the whole composer, so that the balance notice does not move from under
  // a finger either.
  const onMouseDown = useCallback(
    (event: MouseEvent) => {
      const textarea = textareaRef.current;
      const target = event.target as Node;
      const isTextInUse =
        document.activeElement === textarea && target !== textarea;
      if (
        isTextInUse &&
        event.currentTarget.contains(target) &&
        !window.matchMedia(DESKTOP_QUERY).matches
      ) {
        event.preventDefault();
      }
    },
    [textareaRef]
  );

  return { isExpanded, isMoving, onFocus, onBlur, onMouseDown };
};
