"use client";

import { type RefObject, useLayoutEffect } from "react";

import { isTouchOnly } from "./is-touch-only";

type UseQuestionFocusOptions = {
  index: number;
  isOpenQuestion: boolean;
  cardRef: RefObject<HTMLElement | null>;
  composerRef: RefObject<HTMLElement | null>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  fieldRef: RefObject<HTMLTextAreaElement>;
};

/**
 * Focuses each question as it appears, so that a screen reader reads it and the
 * keys work: its heading, or on desktop the field of an open question. The
 * focus is taken only from the composer, the card or nowhere.
 */
export const useQuestionFocus = ({
  index,
  isOpenQuestion,
  cardRef,
  composerRef,
  headingRef,
  fieldRef,
}: UseQuestionFocusOptions): void => {
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs for each question
  useLayoutEffect(() => {
    const active = document.activeElement;
    const isOurs =
      !active ||
      active === document.body ||
      composerRef.current?.contains(active) ||
      cardRef.current?.contains(active);
    if (!isOurs) {
      return;
    }
    const target =
      isOpenQuestion && !isTouchOnly() ? fieldRef.current : headingRef.current;
    target?.focus({ preventScroll: true });
  }, [index]);
};
