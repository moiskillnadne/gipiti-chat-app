/**
 * The pager of the usage table over a cursor list. The API gives no offset,
 * only the `nextCursor` of a page, so the pager keeps the cursors of the
 * pages it has passed: the stack holds the cursor of every page after the
 * first (the first has none). "Next" pushes the current page's `nextCursor`,
 * "previous" pops.
 *
 * A cursor is a position (the last row of the page before), not an offset, so
 * rows that arrive while the user is on page 3 never shift pages 2 or 3: they
 * show up on page 1 the next time the stack is empty. The only drift is the
 * "from" and "to" numbers, which count from the stack depth.
 */
export type CursorStack = readonly string[];

export const EMPTY_CURSOR_STACK: CursorStack = [];

/** The cursor to request the current page with; `null` on the first page. */
export const getCurrentCursor = (stack: CursorStack): string | null =>
  stack.at(-1) ?? null;

/** Zero-based index of the current page. */
export const getPageIndex = (stack: CursorStack): number => stack.length;

export const pushCursor = (
  stack: CursorStack,
  nextCursor: string
): CursorStack => [...stack, nextCursor];

/** One page back; the first page stays the first. */
export const popCursor = (stack: CursorStack): CursorStack =>
  stack.slice(0, -1);

/**
 * The stack after the filter changed: a cursor of one list means nothing in
 * another, so the table goes back to the first page. The same stack object is
 * returned when the filter is unchanged.
 */
export const resetStackOnFilterChange = <Filter>(
  stack: CursorStack,
  previousFilter: Filter,
  nextFilter: Filter
): CursorStack => (previousFilter === nextFilter ? stack : EMPTY_CURSOR_STACK);

export type PageRange = { start: number; end: number };

/**
 * The "1–20" of "1–20 of 45", from the page index and the rows on the page.
 * Null when the page has no rows (it failed to load, or its rows are gone):
 * there is no range to show then.
 */
export const getPageRange = ({
  pageIndex,
  pageSize,
  itemCount,
}: {
  pageIndex: number;
  pageSize: number;
  itemCount: number;
}): PageRange | null => {
  if (itemCount === 0) {
    return null;
  }
  const offset = pageIndex * pageSize;

  return { start: offset + 1, end: offset + itemCount };
};
