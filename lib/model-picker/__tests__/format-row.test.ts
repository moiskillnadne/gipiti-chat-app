import { describe, expect, it } from "vitest";

import {
  formatAnswerSeconds,
  lowerFirst,
  splitMatch,
} from "@/lib/model-picker/format-row";

describe("formatAnswerSeconds", () => {
  it("uses one decimal with a comma under 3 seconds", () => {
    expect(formatAnswerSeconds(2.44)).toBe("2,4");
  });

  it("rounds to whole seconds from 3 seconds", () => {
    expect(formatAnswerSeconds(3)).toBe("3");
    expect(formatAnswerSeconds(7.6)).toBe("8");
  });
});

describe("splitMatch", () => {
  it("splits around a case-insensitive match", () => {
    expect(splitMatch("Sonnet 5", "SON")).toEqual({
      before: "",
      match: "Son",
      after: "net 5",
    });
  });

  it("returns null for an empty query or no match", () => {
    expect(splitMatch("Sonnet 5", "  ")).toBeNull();
    expect(splitMatch("Sonnet 5", "opus")).toBeNull();
  });
});

describe("lowerFirst", () => {
  it("lowers the first letter only", () => {
    expect(lowerFirst("Сначала быстрые")).toBe("сначала быстрые");
  });
});
