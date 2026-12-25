import { describe, expect, it } from "vitest";

import { isRefusedLookup } from "@/lib/messages/refused-lookup";
import type { ChatMessage } from "@/lib/types";

type Part = ChatMessage["parts"][number];

const partOf = (type: string, state: string, output?: unknown): Part =>
  ({ type, state, output, toolCallId: "call-1", input: {} }) as Part;

const REFUSAL = { error: "not run", refusalReason: "balance" };

describe("isRefusedLookup", () => {
  it.each(["tool-webSearch", "tool-extractUrl"])(
    "is true for a %s the balance did not cover",
    (type) => {
      expect(isRefusedLookup(partOf(type, "output-available", REFUSAL))).toBe(
        true
      );
    }
  );

  it.each([
    ["a failed search", "tool-webSearch", "output-available", { error: "x" }],
    ["a finished search", "tool-webSearch", "output-available", {}],
    ["a running search", "tool-webSearch", "input-available", undefined],
    ["a refused image", "tool-generateImage", "output-available", REFUSAL],
  ])("is false for %s", (_name, type, state, output) => {
    expect(isRefusedLookup(partOf(type, state, output))).toBe(false);
  });
});
