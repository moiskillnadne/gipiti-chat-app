import { describe, expect, it } from "vitest";

import {
  EMPTY_CURSOR_STACK,
  getCurrentCursor,
  getPageIndex,
  getPageRange,
  popCursor,
  pushCursor,
  resetStackOnFilterChange,
} from "@/components/token-history-pager";

describe("the cursor stack of the usage table pager", () => {
  it("starts on the first page, which has no cursor", () => {
    // Arrange
    const stack = EMPTY_CURSOR_STACK;

    // Act
    const cursor = getCurrentCursor(stack);

    // Assert
    expect(cursor).toBeNull();
    expect(getPageIndex(stack)).toBe(0);
  });

  it("goes forward by pushing the next cursor and back by popping it", () => {
    // Arrange
    const onPageTwo = pushCursor(EMPTY_CURSOR_STACK, "cursor-after-page-1");
    const onPageThree = pushCursor(onPageTwo, "cursor-after-page-2");

    // Act
    const backToPageTwo = popCursor(onPageThree);

    // Assert
    expect(getCurrentCursor(onPageThree)).toBe("cursor-after-page-2");
    expect(getPageIndex(onPageThree)).toBe(2);
    expect(getCurrentCursor(backToPageTwo)).toBe("cursor-after-page-1");
    expect(getPageIndex(backToPageTwo)).toBe(1);
  });

  it("does not go back from the first page and never mutates a stack", () => {
    // Arrange
    const onPageTwo = pushCursor(EMPTY_CURSOR_STACK, "cursor-after-page-1");

    // Act
    const firstPage = popCursor(popCursor(onPageTwo));

    // Assert
    expect(firstPage).toEqual([]);
    expect(onPageTwo).toEqual(["cursor-after-page-1"]);
    expect(EMPTY_CURSOR_STACK).toEqual([]);
  });
});

describe("getPageRange", () => {
  it("counts from the page index and ends at the last row shown", () => {
    // Arrange
    const pageSize = 20;

    // Act
    const first = getPageRange({ pageIndex: 0, pageSize, itemCount: 20 });
    const last = getPageRange({ pageIndex: 2, pageSize, itemCount: 5 });

    // Assert
    expect(first).toEqual({ start: 1, end: 20 });
    expect(last).toEqual({ start: 41, end: 45 });
  });

  it("has no range for a page without rows, such as a page that failed to load", () => {
    // Arrange
    const input = { pageIndex: 1, pageSize: 20, itemCount: 0 };

    // Act
    const range = getPageRange(input);

    // Assert
    expect(range).toBeNull();
  });
});

describe("resetting the stack when the filter changes", () => {
  it("goes back to the first page when the filter changes", () => {
    // Arrange
    const stack = pushCursor(pushCursor(EMPTY_CURSOR_STACK, "c1"), "c2");

    // Act
    const next = resetStackOnFilterChange(stack, null, "api");

    // Assert
    expect(next).toEqual([]);
    expect(getPageIndex(next)).toBe(0);
  });

  it("keeps the very same stack when the filter is unchanged", () => {
    // Arrange
    const stack = pushCursor(EMPTY_CURSOR_STACK, "c1");

    // Act
    const next = resetStackOnFilterChange(stack, "chat", "chat");

    // Assert
    expect(next).toBe(stack);
  });
});
