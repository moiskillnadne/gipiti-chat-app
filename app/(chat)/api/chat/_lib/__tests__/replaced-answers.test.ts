import { describe, expect, it } from "vitest";

import type { ChatMessage, TurnStopReason } from "@/lib/types";

import { shouldReplaceAnswers } from "../replaced-answers";
import type { TurnOutcome } from "../turn-lifecycle";

const answer = (...parts: unknown[]): ChatMessage[] => [
  { id: "a", role: "assistant", parts } as ChatMessage,
];

const replaces = (
  turnOutcome: TurnOutcome | undefined,
  messages: ChatMessage[],
  stopReason: TurnStopReason | undefined = "user",
  isCutByBalance = false
): boolean =>
  shouldReplaceAnswers({
    turnOutcome,
    stopReason,
    isCutByBalance,
    messages,
  });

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
    [
      "a question card",
      {
        type: "tool-askUser",
        state: "output-available",
        input: {
          questions: [
            { question: "Q", options: [{ label: "a" }, { label: "b" }] },
          ],
        },
        output: { status: "shown" },
      },
    ],
  ])("replaces with an answer that has %s", (_name, part) => {
    expect(replaces("completed", answer(part))).toBe(true);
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
    expect(replaces("aborted", answer(...parts))).toBe(false);
  });

  it("keeps the old answer when the turn failed, even with some text", () => {
    const partial = answer({ type: "text", text: "half" });

    expect(replaces("errored", partial)).toBe(false);
  });

  it("replaces for a stopped turn with text", () => {
    const partial = answer({ type: "text", text: "half" });

    expect(replaces("aborted", partial)).toBe(true);
  });

  it.each([
    ["a stalled model", "aborted", "stalled", false],
    ["the time limit", "aborted", "time_limit", false],
    ["an unknown outcome", undefined, "user", false],
    ["a skipped turn", "skipped", "user", false],
    ["an answer the balance cut", "completed", "user", true],
  ] as const)(
    "keeps the old answer after %s",
    (_name, outcome, stopReason, isCutByBalance) => {
      const partial = answer({ type: "text", text: "half" });

      expect(replaces(outcome, partial, stopReason, isCutByBalance)).toBe(
        false
      );
    }
  );
});
