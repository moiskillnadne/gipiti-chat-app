"use client";

import { type MutableRefObject, type RefObject, useEffect, useRef } from "react";

export type InputModality = "pointer" | "key";

/**
 * Whether the last input was a pointer or a key, kept on the element as
 * `data-input`. An iPhone draws the focus ring for a focus moved by code after
 * a tap; a sheet hides it then, and a key brings it back. Listens while the
 * sheet is closed too: the tap that opens it comes before its content.
 */
export function useInputModality(
  elementRef: RefObject<HTMLElement | null>
): MutableRefObject<InputModality> {
  const modalityRef = useRef<InputModality>("pointer");

  useEffect(() => {
    const remember = (modality: InputModality): void => {
      modalityRef.current = modality;
      if (elementRef.current) {
        elementRef.current.dataset.input = modality;
      }
    };
    const onPointerDown = (): void => remember("pointer");
    const onKeyDown = (): void => remember("key");
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);

    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [elementRef]);

  return modalityRef;
}
