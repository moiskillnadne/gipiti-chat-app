import { generateText, isStepCount } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { hasAskedUser } from "@/app/(chat)/api/chat/_lib/has-asked-user";
import { askUser } from "@/lib/ai/tools/ask-user";

const step = (...toolNames: string[]) => ({
  toolResults: toolNames.map((toolName) => ({ toolName })),
});

/** Calls `askUser` with `input` once, then answers with text. */
const runTurn = async (input: unknown) => {
  const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };
  let callCount = 0;
  const model = new MockLanguageModelV4({
    doGenerate: () => {
      callCount += 1;
      const isFirst = callCount === 1;
      return Promise.resolve({
        content: isFirst
          ? [
              {
                type: "tool-call",
                toolCallId: "call-1",
                toolName: "askUser",
                input: JSON.stringify(input),
              },
            ]
          : [{ type: "text", text: "done" }],
        finishReason: {
          unified: isFirst ? "tool-calls" : "stop",
          raw: undefined,
        },
        usage,
        warnings: [],
      } as never);
    },
  });
  return await generateText({
    model,
    prompt: "plan",
    tools: { askUser },
    stopWhen: [isStepCount(3), hasAskedUser],
  });
};

describe("hasAskedUser", () => {
  it("is true when the last step has an askUser result", () => {
    expect(hasAskedUser({ steps: [step("webSearch", "askUser")] })).toBe(true);
  });

  it.each([
    ["no steps", []],
    ["another tool", [step("webSearch")]],
    ["a card only in an earlier step", [step("askUser"), step()]],
  ])("is false with %s", (_name, steps) => {
    expect(hasAskedUser({ steps })).toBe(false);
  });

  it("stops a turn after a shown card", async () => {
    const result = await runTurn({
      questions: [{ question: "Q", options: [{ label: "a" }, { label: "b" }] }],
    });

    expect(result.steps).toHaveLength(1);
  });

  it("lets the model try again after a refused input", async () => {
    const result = await runTurn({ questions: [] });

    expect(result.steps).toHaveLength(2);
    expect(result.text).toBe("done");
  });
});
