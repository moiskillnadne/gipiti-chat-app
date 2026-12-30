"use client";

import { useRef } from "react";

import { SECTION_TITLE_ID } from "../../_components/section-header";

export type ReturnFocus = {
  /** Takes the control that opens; Safari does not focus a clicked button. */
  remember: (opener: HTMLElement) => void;
  /** For `onCloseAutoFocus` of a dialog that has no Radix trigger. */
  restore: (event: Event) => void;
};

export const useReturnFocus = (): ReturnFocus => {
  const openerRef = useRef<HTMLElement | null>(null);

  return {
    remember: (opener: HTMLElement): void => {
      openerRef.current = opener;
    },
    restore: (event: Event): void => {
      event.preventDefault();
      const opener = openerRef.current;
      // A row that left the page with its dialog: the section's title.
      const target = opener?.isConnected
        ? opener
        : document.getElementById(SECTION_TITLE_ID);
      target?.focus();
    },
  };
};
