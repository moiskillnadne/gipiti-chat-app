import { type RefObject, useEffect, useRef } from "react";

/** For what appears in place of the control that had the focus. */
export const useFocusOnMount = <Element extends HTMLElement>(
  isWanted: boolean
): RefObject<Element> => {
  const ref = useRef<Element>(null);

  useEffect(() => {
    if (isWanted) {
      ref.current?.focus();
    }
  }, [isWanted]);

  return ref;
};
