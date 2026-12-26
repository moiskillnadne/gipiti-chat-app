import { useRef } from "react";

/**
 * A controlled dialog has no trigger to give the focus back to: remember what
 * had it on opening and restore it on close.
 */
export const useReturnFocus = (): {
  rememberFocus: () => void;
  restoreFocus: (event: Event) => void;
} => {
  const openerRef = useRef<HTMLElement | null>(null);

  return {
    rememberFocus: (): void => {
      openerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    },
    restoreFocus: (event: Event): void => {
      event.preventDefault();
      openerRef.current?.focus();
    },
  };
};
