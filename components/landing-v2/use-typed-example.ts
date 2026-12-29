"use client";

import { type RefObject, useCallback, useRef } from "react";

const TYPING_STEP_MS = 32;
const TYPING_CHARACTERS_PER_STEP = 2;

type TypedExample = {
  /** Types `text` into the field, at once under reduced motion. */
  type: (text: string) => void;
  /** Puts the whole example in at once and stops. */
  finish: () => void;
  stop: () => void;
  isTyping: () => boolean;
  /** The text of the field; the whole example while it is still being typed. */
  read: () => string;
};

/**
 * The typing effect. It writes into the DOM field, so that typing re-renders
 * nothing.
 */
export const useTypedExample = (
  fieldRef: RefObject<HTMLTextAreaElement>
): TypedExample => {
  const timerRef = useRef<number | undefined>(undefined);
  /** The example being typed, until it is finished or stopped. */
  const typingRef = useRef<string | null>(null);

  const stop = useCallback((): void => {
    window.clearInterval(timerRef.current);
    typingRef.current = null;
  }, []);

  const finish = useCallback((): void => {
    const field = fieldRef.current;
    if (field && typingRef.current !== null) {
      field.value = typingRef.current;
    }
    stop();
  }, [fieldRef, stop]);

  const type = useCallback(
    (text: string): void => {
      stop();
      const field = fieldRef.current;
      if (!field) {
        return;
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        field.value = text;
        return;
      }
      let length = 0;
      typingRef.current = text;
      timerRef.current = window.setInterval(() => {
        length += TYPING_CHARACTERS_PER_STEP;
        field.value = text.slice(0, length);
        if (length >= text.length) {
          stop();
        }
      }, TYPING_STEP_MS);
    },
    [fieldRef, stop]
  );

  const isTyping = useCallback((): boolean => typingRef.current !== null, []);

  const read = useCallback(
    (): string => typingRef.current ?? fieldRef.current?.value ?? "",
    [fieldRef]
  );

  return { type, finish, stop, isTyping, read };
};
