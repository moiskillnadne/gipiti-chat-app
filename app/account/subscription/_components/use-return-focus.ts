import { type RefObject, useLayoutEffect, useRef } from "react";
import { SECTION_TITLE_ID } from "../../_components/section-header";

/**
 * A controlled dialog has no trigger to give the focus back to. It goes to the
 * opener (held by ref: Safari does not focus a clicked button); when a finished
 * cancel or resume has removed the opener, to the section heading.
 */
export const useReturnFocus = (): {
  openerRef: RefObject<HTMLButtonElement>;
  rememberOpening: () => void;
  restoreFocus: (event: Event) => void;
} => {
  const openerRef = useRef<HTMLButtonElement>(null);
  const openedRef = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(
    () => () => {
      const opened = openedRef.current;
      const active = document.activeElement;
      // Gone while it, or nothing, has the focus.
      if (opened && (active === opened || active === document.body)) {
        document.getElementById(SECTION_TITLE_ID)?.focus();
      }
    },
    []
  );

  return {
    openerRef,
    rememberOpening: (): void => {
      openedRef.current = openerRef.current;
    },
    restoreFocus: (event: Event): void => {
      event.preventDefault();
      if (openerRef.current?.isConnected) {
        openerRef.current.focus();
        return;
      }
      document.getElementById(SECTION_TITLE_ID)?.focus();
    },
  };
};
