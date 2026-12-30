"use client";

import {
  createContext,
  type MutableRefObject,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

/** When the placeholder line of the awaited answer appeared. */
const LineHandoverContext = createContext<MutableRefObject<
  number | null
> | null>(null);

/**
 * Lets the line of a new message go on where the line shown before the message
 * arrived left off: the same minimum time and the same wait without news.
 */
export function LineHandoverProvider({ children }: { children: ReactNode }) {
  const sinceRef = useRef<number | null>(null);

  return (
    <LineHandoverContext.Provider value={sinceRef}>
      {children}
    </LineHandoverContext.Provider>
  );
}

type LineHandoverInput = {
  isPlaceholder: boolean;
  isLoading: boolean;
};

/** For a message's line: since when the line it replaces was shown, or null. */
export const useLineHandover = ({
  isPlaceholder,
  isLoading,
}: LineHandoverInput): number | null => {
  const sinceRef = useContext(LineHandoverContext);
  const [since] = useState(() =>
    isLoading && !isPlaceholder ? (sinceRef?.current ?? null) : null
  );

  useEffect(() => {
    if (!sinceRef) {
      return;
    }
    if (isPlaceholder) {
      sinceRef.current = Date.now();
    } else if (since !== null) {
      sinceRef.current = null;
    }
  }, [isPlaceholder, since, sinceRef]);

  return since;
};
