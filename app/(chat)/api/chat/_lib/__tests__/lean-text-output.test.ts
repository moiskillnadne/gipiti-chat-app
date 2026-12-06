import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";
import { stepCountIs, streamText, tool } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { leanTextOutput } from "../lean-text-output";

const USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

const CALL_WINDOW_CHARS = 400;
const OUTPUT_PROPERTY_LINE = /^\s*output: leanTextOutput,/m;

type TextIdMode = "same-id-every-step" | "new-id-every-step";

const STEP_DELTAS: string[][] = [
  ["Hel", "lo ", "world"],
  ["Second ", "step"],
  ["Last", " one"],
];

const finishPart = (isLastStep: boolean): LanguageModelV3StreamPart => ({
  type: "finish",
  finishReason: isLastStep
    ? { unified: "stop", raw: "stop" }
    : { unified: "tool-calls", raw: "tool_calls" },
  usage: USAGE,
});

/**
 * Three steps, each ending in a tool call except the last. The text id is either shared by every
 * step or different per step (the output transform tracks only the first id it sees).
 */
const buildStepParts = (
  stepIndex: number,
  textIdMode: TextIdMode = "same-id-every-step"
): LanguageModelV3StreamPart[] => {
  const isLastStep = stepIndex === STEP_DELTAS.length - 1;
  const textId =
    textIdMode === "same-id-every-step" ? "text-0" : `text-${stepIndex}`;
  return [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: textId },
    ...STEP_DELTAS[stepIndex].map(
      (delta): LanguageModelV3StreamPart => ({
        type: "text-delta",
        id: textId,
        delta,
      })
    ),
    { type: "text-end", id: textId },
    ...(isLastStep
      ? []
      : [
          {
            type: "tool-call" as const,
            toolCallId: `call-${stepIndex}`,
            toolName: "calculator",
            input: JSON.stringify({ expression: "2+2" }),
          },
        ]),
    finishPart(isLastStep),
  ];
};

const calculator = tool({
  description: "calc",
  inputSchema: z.object({ expression: z.string() }),
  execute: async () => ({ result: 4 }),
});

const runTurn = async (
  useLeanOutput: boolean,
  textIdMode: TextIdMode = "same-id-every-step"
) => {
  const callOptions: LanguageModelV3CallOptions[] = [];
  let stepIndex = 0;
  const model = new MockLanguageModelV3({
    doStream: (options) => {
      callOptions.push(options);
      const parts = buildStepParts(stepIndex++, textIdMode);
      return Promise.resolve({
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            for (const part of parts) {
              controller.enqueue(part);
            }
            controller.close();
          },
        }),
      });
    },
  });
  const result = streamText({
    model,
    messages: [{ role: "user", content: "hi" }],
    tools: { calculator },
    stopWhen: stepCountIs(STEP_DELTAS.length + 1),
    ...(useLeanOutput ? { output: leanTextOutput } : {}),
  });
  const uiChunks: unknown[] = [];
  for await (const chunk of result.toUIMessageStream()) {
    uiChunks.push(chunk);
  }
  return { result, uiChunks, callOptions };
};

describe("leanTextOutput", () => {
  it("streams the same UI chunks as the default output across steps with one text id", async () => {
    const defaultRun = await runTurn(false);
    const leanRun = await runTurn(true);

    expect(leanRun.uiChunks).toEqual(defaultRun.uiChunks);
  });

  it("keeps result.text and every step text identical to the default output", async () => {
    const defaultRun = await runTurn(false);
    const leanRun = await runTurn(true);

    const defaultSteps = await defaultRun.result.steps;
    const leanSteps = await leanRun.result.steps;
    expect(await leanRun.result.text).toBe(await defaultRun.result.text);
    expect(leanSteps.map((step) => step.text)).toEqual(
      defaultSteps.map((step) => step.text)
    );
    expect(leanSteps.map((step) => step.text)).toEqual(
      STEP_DELTAS.map((deltas) => deltas.join(""))
    );
  });

  it("sends responseFormat undefined to the model on every step", async () => {
    const { callOptions } = await runTurn(true);

    expect(callOptions).toHaveLength(STEP_DELTAS.length);
    for (const options of callOptions) {
      expect(options.responseFormat).toBeUndefined();
    }
  });

  it("publishes only numbers on partialOutputStream, never a copy of the text", async () => {
    // Regression guard (GIPITI-277): a string here means the whole answer is copied per delta.
    const parts: LanguageModelV3StreamPart[] = buildStepParts(2);
    const model = new MockLanguageModelV3({
      doStream: () =>
        Promise.resolve({
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              for (const part of parts) {
                controller.enqueue(part);
              }
              controller.close();
            },
          }),
        }),
    });
    const result = streamText({
      model,
      messages: [{ role: "user", content: "hi" }],
      output: leanTextOutput,
    });

    const partialValues: unknown[] = [];
    for await (const partial of result.partialOutputStream) {
      partialValues.push(partial);
    }

    expect(partialValues.length).toBeGreaterThan(0);
    expect(partialValues.every((value) => typeof value === "number")).toBe(
      true
    );
  });

  it("streams the same UI chunks and step texts when every step uses a different text id", async () => {
    const defaultRun = await runTurn(false, "new-id-every-step");
    const leanRun = await runTurn(true, "new-id-every-step");

    const defaultSteps = await defaultRun.result.steps;
    const leanSteps = await leanRun.result.steps;
    expect(leanRun.uiChunks).toEqual(defaultRun.uiChunks);
    expect(leanSteps.map((step) => step.text)).toEqual(
      defaultSteps.map((step) => step.text)
    );
  });
});

describe("text-chat handler wiring", () => {
  it("passes leanTextOutput to streamText", () => {
    const source = readFileSync(
      join(process.cwd(), "app/(chat)/api/chat/_lib/handlers/text-chat.ts"),
      "utf8"
    );
    const callStart = source.indexOf("= streamText({");
    const streamTextCall = source.slice(
      callStart,
      callStart + CALL_WINDOW_CHARS
    );

    expect(callStart).toBeGreaterThan(-1);
    expect(source).toContain('from "../lean-text-output"');
    expect(streamTextCall).toMatch(OUTPUT_PROPERTY_LINE);
  });
});
