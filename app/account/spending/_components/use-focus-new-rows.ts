"use client";

import { type RefObject, useEffect, useRef } from "react";

/**
 * «Показать ещё» takes itself away with the last step, and the focus with it.
 * The focus then goes to the first of the rows that just appeared.
 */
export const useFocusNewRows = ({
  hasMore,
  rowCount,
}: {
  hasMore: boolean;
  rowCount: number;
}): {
  listRef: RefObject<HTMLDivElement>;
  rememberRows: () => void;
} => {
  const listRef = useRef<HTMLDivElement>(null);
  const firstNewRow = useRef<number | null>(null);

  useEffect(() => {
    const index = firstNewRow.current;
    if (index === null || rowCount <= index) {
      return;
    }
    firstNewRow.current = null;
    const row = listRef.current?.querySelectorAll("li")[index];
    if (!hasMore && row) {
      row.tabIndex = -1;
      row.focus();
    }
  }, [hasMore, rowCount]);

  return {
    listRef,
    rememberRows: () => {
      firstNewRow.current =
        listRef.current?.querySelectorAll("li").length ?? null;
    },
  };
};
