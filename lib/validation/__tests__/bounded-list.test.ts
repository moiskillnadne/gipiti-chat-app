import { describe, expect, it } from "vitest";
import { z } from "zod";

import { boundedList } from "@/lib/validation/bounded-list";

const schema = boundedList(z.string(), { minLength: 1, maxLength: 3 });

describe("boundedList", () => {
  it("takes a list up to the limit", () => {
    expect(schema.parse(["a", "b", "c"])).toEqual(["a", "b", "c"]);
  });

  it("refuses a longer list without reading its elements", () => {
    const result = schema.safeParse([0, 0, 0, 0]);

    expect(result.error?.issues.map((issue) => issue.code)).toEqual([
      "too_big",
    ]);
  });

  it("refuses a list that is too short", () => {
    expect(schema.safeParse([]).success).toBe(false);
  });

  it("checks the elements of a list within the limit", () => {
    const result = schema.safeParse(["a", 1]);

    expect(result.error?.issues[0]?.path).toEqual([1]);
  });
});
