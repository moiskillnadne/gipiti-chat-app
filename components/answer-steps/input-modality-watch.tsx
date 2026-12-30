"use client";

import { type MutableRefObject, type RefObject, useEffect } from "react";

import {
  type InputModality,
  useInputModality,
} from "@/components/ui/bottom-sheet/use-input-modality";

/**
 * Follows whether the last input was a pointer or a key. Mounted while a window
 * is open, so that a chat does not keep two global listeners per message.
 */
export function InputModalityWatch({
  elementRef,
  targetRef,
}: {
  elementRef: RefObject<HTMLElement>;
  targetRef: MutableRefObject<MutableRefObject<InputModality> | null>;
}) {
  const modalityRef = useInputModality(elementRef);

  useEffect(() => {
    targetRef.current = modalityRef;
  }, [modalityRef, targetRef]);

  return null;
}
