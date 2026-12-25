"use client";

import {
  type FocusEvent,
  type MouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useState,
} from "react";

import { getIsComposerExpanded } from "@/lib/chat/composer-expansion";
import { useAfterClick } from "./use-after-click";
import { DESKTOP_QUERY, useComposerFocus } from "./use-composer-focus";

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
  syncFocus: () => void;
};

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
  const { focus, onFocus, onBlur, syncFocus } = useComposerFocus(
    formRef,
    textareaRef
  );
  const [wasExpanded, setWasExpanded] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const isExpanded = getIsComposerExpanded(wasExpanded, {
    ...focus,
    isOverlayOpen,
    hasText,
    hasFiles,
    isDictating,
  });
  if (isExpanded !== wasExpanded) {
    setWasExpanded(isExpanded);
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

  // A button that got the focus back from a sheet would hold an empty field
  // open: not every browser takes its focus on a press elsewhere. The text is
  // left to the browser, or a scroll of the messages would close the keyboard.
  const { schedule } = useAfterClick();
  useEffect(() => {
    if (!isExpanded || isOverlayOpen) {
      return;
    }
    const onPress = (event: PointerEvent): void => {
      const form = formRef.current;
      const active = document.activeElement;
      const isHeldByButton =
        active !== textareaRef.current && form?.contains(active);
      // The parent holds the balance notice too.
      if (
        !(active instanceof HTMLElement && isHeldByButton) ||
        form?.parentElement?.contains(event.target as Node) ||
        window.matchMedia(DESKTOP_QUERY).matches
      ) {
        return;
      }
      schedule(() => {
        if (document.activeElement === active) {
          active.blur();
        }
      });
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [isExpanded, isOverlayOpen, formRef, textareaRef, schedule]);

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

  return { isExpanded, isMoving, onFocus, onBlur, onMouseDown, syncFocus };
};
