import { describe, expect, it } from "vitest";

import {
  countPages,
  readPage,
  searchFileText,
} from "@/server/modules/projects/file-text/search-file-text";

describe("pages of a file", () => {
  it.each([
    [0, 1],
    [8000, 1],
    [8001, 2],
    [24_000, 3],
  ])("%i characters are %i pages", (length, pages) => {
    expect(countPages("x".repeat(length))).toBe(pages);
  });

  it("splits no character in two", () => {
    const text = `${"x".repeat(7999)}😀tail`;

    expect(readPage(text, 1)).toBe("x".repeat(7999));
    expect(readPage(text, 2)).toBe("😀tail");
  });
});

describe("searchFileText", () => {
  const text = `${"а ".repeat(4500)}Ёжик нёс\nЯБЛОКО домой. ${"б ".repeat(200)}`;

  it.each([["ежик"], ["ЁЖИК"], ["нес яблоко"], ["  Нёс   Яблоко "]])(
    "finds %j whatever the case, ё and line breaks",
    (query) => {
      const result = searchFileText(text, query);

      expect(result.totalMatches).toBe(1);
      expect(result.matches[0].page).toBe(2);
      expect(result.matches[0].passage).toContain("Ёжик нёс\nЯБЛОКО");
    }
  );

  it("falls back to any of the words", () => {
    expect(searchFileText(text, "груша домой").totalMatches).toBe(1);
  });

  it("returns at most five passages, and counts every match", () => {
    const result = searchFileText(
      `слово ${"x ".repeat(400)}`.repeat(8),
      "слово"
    );

    expect(result.totalMatches).toBe(8);
    expect(result.matches).toHaveLength(5);
  });

  it.each([["нигде"], ["   "], ["(.*"]])("finds nothing for %j", (query) => {
    expect(searchFileText(text, query)).toEqual({
      totalMatches: 0,
      matches: [],
    });
  });
});
