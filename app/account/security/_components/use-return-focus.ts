"use client";

import { useRef } from "react";

export type ReturnFocus = {
  /** Call before opening, while the control that opens is still focused. */
  remember: () => void;
  /** For `onCloseAutoFocus` of a dialog that has no Radix trigger. */
  restore: (event: Event) => void;
};

export const useReturnFocus = (): ReturnFocus => {
  const openerRef = useRef<HTMLElement | null>(null);

  return {
    remember: (): void => {
      openerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    },
    restore: (event: Event): void => {
      event.preventDefault();
      openerRef.current?.focus();
    },
  };
};
