import { describe, expect, it } from "vitest";

import { shouldLoadNextPage } from "../chat-history-paging";

const readyToLoad = {
  pageCount: 1,
  hasNoChats: false,
  isSentinelInView: true,
  hasReachedEnd: false,
  isValidating: false,
  hasReadError: false,
};

describe("shouldLoadNextPage", () => {
  it("loads when the sentinel is in view and nothing forbids it", () => {
    expect(shouldLoadNextPage(readyToLoad)).toBe(true);
  });

  it("loads when a validation has just ended while the sentinel is still in view", () => {
    const whileValidating = { ...readyToLoad, isValidating: true };
    const afterValidation = { ...whileValidating, isValidating: false };

    expect(shouldLoadNextPage(whileValidating)).toBe(false);
    expect(shouldLoadNextPage(afterValidation)).toBe(true);
  });

  it("does not load while a validation is in flight", () => {
    expect(shouldLoadNextPage({ ...readyToLoad, isValidating: true })).toBe(
      false
    );
  });

  it("does not load when the sentinel is out of view and chats remain", () => {
    expect(
      shouldLoadNextPage({ ...readyToLoad, isSentinelInView: false })
    ).toBe(false);
  });

  it("does not load past the last page", () => {
    expect(shouldLoadNextPage({ ...readyToLoad, hasReachedEnd: true })).toBe(
      false
    );
  });

  it("does not loop on a failed read", () => {
    expect(shouldLoadNextPage({ ...readyToLoad, hasReadError: true })).toBe(
      false
    );
  });

  it("does not load before the first page is held", () => {
    expect(shouldLoadNextPage({ ...readyToLoad, pageCount: 0 })).toBe(false);
  });

  it("loads when every loaded chat is gone, even with the sentinel out of view", () => {
    expect(
      shouldLoadNextPage({
        ...readyToLoad,
        hasNoChats: true,
        isSentinelInView: false,
      })
    ).toBe(true);
  });

  it("does not load for an empty list at the end of history", () => {
    expect(
      shouldLoadNextPage({
        ...readyToLoad,
        hasNoChats: true,
        isSentinelInView: false,
        hasReachedEnd: true,
      })
    ).toBe(false);
  });
});
