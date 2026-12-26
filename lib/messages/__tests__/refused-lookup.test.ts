import { describe, expect, it } from "vitest";

import { getLookupRefusalReason } from "@/lib/messages/refused-lookup";
import type { ChatMessage } from "@/lib/types";

type Part = ChatMessage["parts"][number];

const partOf = (type: string, state: string, output?: unknown): Part =>
  ({ type, state, output, toolCallId: "call-1", input: {} }) as Part;

const REFUSAL = { error: "not run", refusalReason: "balance" };

describe("getLookupRefusalReason", () => {
  it.each([
    ["tool-webSearch", "balance"],
    ["tool-extractUrl", "balance"],
    ["tool-webSearch", "disabled"],
    ["tool-readProjectFile", "balance"],
  ])("reads the reason of a %s refused as %s", (type, refusalReason) => {
    const part = partOf(type, "output-available", {
      error: "not run",
      refusalReason,
    });

    expect(getLookupRefusalReason(part)).toBe(refusalReason);
  });

  it.each([
    ["a failed search", "tool-webSearch", "output-available", { error: "x" }],
    ["a finished search", "tool-webSearch", "output-available", {}],
    ["a running search", "tool-webSearch", "input-available", undefined],
    ["a refused image", "tool-generateImage", "output-available", REFUSAL],
  ])("is null for %s", (_name, type, state, output) => {
    expect(getLookupRefusalReason(partOf(type, state, output))).toBeNull();
  });
});
