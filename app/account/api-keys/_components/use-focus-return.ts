"use client";

import { useCallback, useEffect, useRef } from "react";
import { SECTION_TITLE_ID } from "../../_components/section-header";

/**
 * The key dialogs have no trigger to give the focus back to. Once they are all
 * closed it goes to what opened the first of them; when that has left the page
 * or is disabled, to the section heading.
 */
export const useFocusReturn = (
  isDialogOpen: boolean
): ((opener: HTMLElement) => void) => {
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const opener = openerRef.current;
    if (isDialogOpen || !opener) {
      return;
    }
    // After the dialog's own focus handling, which also waits a tick.
    const timer = setTimeout(() => {
      openerRef.current = null;
      const isUsable = opener.isConnected && !opener.matches(":disabled");
      const target = isUsable
        ? opener
        : document.getElementById(SECTION_TITLE_ID);
      target?.focus();
    }, 0);

    return () => clearTimeout(timer);
  }, [isDialogOpen]);

  return useCallback((opener: HTMLElement): void => {
    openerRef.current = opener;
  }, []);
};
