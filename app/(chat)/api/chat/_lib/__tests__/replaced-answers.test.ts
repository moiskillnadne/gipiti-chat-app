import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@/lib/types";

import { shouldReplaceAnswers } from "../replaced-answers";

const answer = (...parts: unknown[]): ChatMessage[] => [
  { id: "a", role: "assistant", parts } as ChatMessage,
];

const mediaCard = (status: string) => ({
  type: "data-mediaGeneration",
  data: { status },
});

describe("shouldReplaceAnswers", () => {
  it.each([
    ["text", { type: "text", text: "hello" }],
    ["a file", { type: "file", mediaType: "image/png", url: "u" }],
    ["a finished media card", mediaCard("done")],
    [
      "a generated document",
      {
        type: "tool-generatePdf",
        state: "output-available",
        output: { pdfUrl: "u" },
      },
    ],
    [
      "a change waiting for confirmation",
      {
        type: "tool-callIntegrationTool",
        state: "output-available",
        output: { actionId: "1" },
      },
    ],
  ])("replaces with an answer that has %s", (_name, part) => {
    expect(shouldReplaceAnswers("completed", answer(part))).toBe(true);
  });

  it.each([
    ["nothing", []],
    ["blank text", [{ type: "text", text: "  " }]],
    ["only reasoning", [{ type: "reasoning", text: "hm" }]],
    ["only the stop mark", [{ type: "data-interrupted", data: {} }]],
    ["a stopped media card", [mediaCard("stopped")]],
    ["a failed media card", [mediaCard("error")]],
    [
      "a refused image",
      [
        {
          type: "tool-generateImage",
          state: "output-available",
          output: { imageUrl: undefined, refusalReason: "balance" },
        },
      ],
    ],
    [
      "only a web search",
      [{ type: "tool-webSearch", state: "output-available", output: {} }],
    ],
  ])("keeps the old answer when the new one has %s", (_name, parts) => {
    expect(shouldReplaceAnswers("aborted", answer(...parts))).toBe(false);
  });

  it("keeps the old answer when the turn failed, even with some text", () => {
    const partial = answer({ type: "text", text: "half" });

    expect(shouldReplaceAnswers("errored", partial)).toBe(false);
  });

  it("replaces for a stopped turn with text", () => {
    const partial = answer({ type: "text", text: "half" });

    expect(shouldReplaceAnswers("aborted", partial)).toBe(true);
  });
});
