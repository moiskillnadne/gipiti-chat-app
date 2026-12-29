import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("getFirstLetter in a browser without Intl.Segmenter", () => {
  beforeEach(() => {
    const { Segmenter: _segmenter, ...oldIntl } =
      Object.getOwnPropertyDescriptors(Intl);
    vi.stubGlobal("Intl", Object.defineProperties({}, oldIntl));
    // The module looks for the segmenter when it loads.
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ["курсовая", "К"],
    ["  ёлка", "Ё"],
    ["🚀 запуск", "🚀"],
    ["👨‍👩‍👧 семья", "👨"],
    ["", "#"],
    ["   ", "#"],
  ])("loads and takes the first character of %j", async (name, expected) => {
    const { getFirstLetter } = await import(
      "@/components/projects/model/first-letter"
    );

    expect("Segmenter" in Intl).toBe(false);
    expect(getFirstLetter(name)).toBe(expected);
  });
});
