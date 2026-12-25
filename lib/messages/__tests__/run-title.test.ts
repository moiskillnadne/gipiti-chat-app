import { describe, expect, it } from "vitest";

import { getRunTitleKey } from "@/lib/messages/run-title";
import type { ChatMessage } from "@/lib/types";

type Part = ChatMessage["parts"][number];

const toolPart = (type: string, output: unknown = {}): Part =>
  ({
    type,
    state: "output-available",
    output,
    toolCallId: "call-1",
    input: {},
  }) as Part;

const thought = { type: "reasoning", text: "hm" } as Part;
const off = toolPart("tool-webSearch", { refusalReason: "disabled" });
const broke = toolPart("tool-webSearch", { refusalReason: "balance" });
const search = toolPart("tool-webSearch", { results: [] });
const failedSearch = toolPart("tool-webSearch", { error: "down" });
const unread = toolPart("tool-readProjectFile", { refusalReason: "balance" });
const calculation = toolPart("tool-calculator");

describe("getRunTitleKey", () => {
  it.each([
    ["a disabled search", [off], "searchOffTitle"],
    ["thoughts and a disabled search", [thought, off], "searchOffTitle"],
    ["a search the balance did not cover", [broke], "searchSkippedTitle"],
    ["both reasons", [broke, off], "searchOffTitle"],
    ["a file the balance did not cover", [unread], "fileSkippedTitle"],
    ["a refused file and search", [unread, broke], "searchSkippedTitle"],
    ["only a thought", [thought], "thoughtFor"],
    ["one search", [search], "lookedItUp"],
    ["one failed search", [failedSearch], "lookedItUp"],
    ["a search and a refused one", [search, broke], "researched"],
    ["a calculation and a refused search", [calculation, off], "researched"],
    ["a thought and a search", [thought, search], "researched"],
  ])("titles %s", (_name, parts, expected) => {
    expect(getRunTitleKey(parts)).toBe(expected);
  });
});
