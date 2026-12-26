import { useEffect, useState } from "react";

const NARROW_QUERY = "(max-width: 767px)";

/**
 * Whether the screen is below the desktop width; `undefined` until it is known,
 * so that a dialog open on load does not start in the wrong shell.
 */
export const useIsNarrow = (): boolean | undefined => {
  const [isNarrow, setIsNarrow] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const update = (): void => setIsNarrow(query.matches);
    update();
    query.addEventListener("change", update);

    return () => query.removeEventListener("change", update);
  }, []);

  return isNarrow;
};
