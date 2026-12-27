"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { browserClipboard, writeTextToClipboard } from "@/lib/dom/clipboard";

const COPIED_RESET_MS = 2000;

export type CopyToClipboard = {
  /** True for a moment after the text reached the clipboard. */
  isCopied: boolean;
  /** True once the text has been copied at least once since mounting. */
  hasEverCopied: boolean;
  /** Copies the text; resolves to whether it reached the clipboard. */
  copy: (text: string) => Promise<boolean>;
};

/**
 * `containerRef` is the dialog the copy button is in: the fallback copy needs
 * its temporary field inside it (see `copyWithSelectionIn`).
 */
export const useCopyToClipboard = (
  containerRef?: RefObject<HTMLElement | null>
): CopyToClipboard => {
  const [isCopied, setIsCopied] = useState(false);
  const [hasEverCopied, setHasEverCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) {
        clearTimeout(resetTimer.current);
      }
    },
    []
  );

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      const hasCopied = await writeTextToClipboard(
        text,
        browserClipboard(containerRef?.current ?? null)
      );
      if (!hasCopied) {
        return false;
      }
      setIsCopied(true);
      setHasEverCopied(true);
      if (resetTimer.current) {
        clearTimeout(resetTimer.current);
      }
      resetTimer.current = setTimeout(
        () => setIsCopied(false),
        COPIED_RESET_MS
      );

      return true;
    },
    [containerRef]
  );

  return { isCopied, hasEverCopied, copy };
};
