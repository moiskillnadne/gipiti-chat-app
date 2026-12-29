import { describe, expect, it } from "vitest";

import { toCoverWidth } from "../cover-sizes";

describe("toCoverWidth", () => {
  it.each([
    ["a wide render in a square", { width: 1600, height: 900 }, 480],
    ["a square render", { width: 1024, height: 1024 }, 270],
    ["a tall render", { width: 900, height: 1600 }, 270],
  ])("sizes %s", (_label, sample, width) => {
    expect(toCoverWidth({ width: 270, height: 270 }, sample)).toBe(width);
  });
});
