"use client";

import {
  createContext,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

/** When the placeholder line of the awaited answer appeared. */
const LineHandoverContext = createContext<MutableRefObject<
  number | null
> | null>(null);

/** The scrolling list of messages, which ends where the composer begins. */
const MessageListContext = createContext<RefObject<HTMLElement> | null>(null);

export const useMessageListRef = (): RefObject<HTMLElement> | null =>
  useContext(MessageListContext);

/**
 * What the lines of one list share. It lets the line of a new message go on where the line shown before the message
 * arrived left off: the same minimum time and the same wait without news.
 */
export function LineHandoverProvider({
  listRef,
  children,
}: {
  listRef: RefObject<HTMLElement>;
  children: ReactNode;
}) {
  const sinceRef = useRef<number | null>(null);

  return (
    <LineHandoverContext.Provider value={sinceRef}>
      <MessageListContext.Provider value={listRef}>
        {children}
      </MessageListContext.Provider>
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
