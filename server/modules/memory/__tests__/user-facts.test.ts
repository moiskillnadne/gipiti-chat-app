import { describe, expect, it, vi } from "vitest";

import { checkFactText } from "@/server/modules/memory/check-fact-text";
import { toMemories } from "@/server/modules/memory/list-memories";
import { toStoredFactText } from "@/server/modules/memory/to-stored-fact-text";

vi.mock("@/server/db/connection", () => ({ db: {} }));

describe("the text of a fact the user typed", () => {
  it("is one line with single spaces and no control characters", () => {
    expect(toStoredFactText("  Likes\n\tshort \u0007 answers\u007f ")).toBe(
      "Likes short answers"
    );
  });

  it("keeps the words, case and quote marks as written", () => {
    expect(toStoredFactText("Ёлка «Север» — 5")).toBe("Ёлка «Север» — 5");
  });

  it("is refused when nothing is left", () => {
    expect(checkFactText(" \n\u0001 ")).toBeNull();
  });

  it("counts characters as the column does, not UTF-16 units", () => {
    expect(checkFactText("😀".repeat(240))).toBe("😀".repeat(240));
    expect(checkFactText("😀".repeat(241))).toBeNull();
  });

  it("is measured after normalising", () => {
    expect(checkFactText(`${"a".repeat(240)}   `)).toHaveLength(240);
  });
});

describe("the list of memories", () => {
  it("separates the account memory from the projects", () => {
    expect(
      toMemories([
        { projectId: null, isEnabled: false, factCount: 3 },
        { projectId: "p1", isEnabled: true, factCount: 1 },
      ])
    ).toEqual({
      account: { isEnabled: false, factCount: 3 },
      projects: [{ projectId: "p1", isEnabled: true, factCount: 1 }],
    });
  });
});
