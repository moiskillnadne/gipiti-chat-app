import type {
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { isStepCount, type ModelMessage, streamText, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { FINAL_ANSWER_REMINDER, prepareFinalStep } from "../final-step";

const STEP_LIMIT = 3;
const MENTIONS_LANGUAGE = /language/i;
const TOOL_NAME = "webSearch";

const toStream = (
  parts: LanguageModelV4StreamPart[]
): Promise<{ stream: ReadableStream<LanguageModelV4StreamPart> }> =>
  Promise.resolve({
    stream: new ReadableStream<LanguageModelV4StreamPart>({
      start(controller) {
        for (const part of parts) {
          controller.enqueue(part);
        }
        controller.close();
      },
    }),
  });

const STEP_USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

/** Calls the search tool whenever one is offered, and answers only without tools. */
const buildToolHungryModel = (calls: LanguageModelV4CallOptions[]) =>
  new MockLanguageModelV4({
    provider: "test-provider",
    modelId: "test-model",
    doStream: (options: LanguageModelV4CallOptions) => {
      calls.push(options);
      const stepNumber = calls.length;
      if ((options.tools ?? []).length > 0) {
        return toStream([
          { type: "stream-start", warnings: [] },
          {
            type: "tool-call",
            toolCallId: `call-${stepNumber}`,
            toolName: TOOL_NAME,
            input: "{}",
          },
          {
            type: "finish",
            finishReason: { unified: "tool-calls", raw: "tool_calls" },
            usage: STEP_USAGE,
          },
        ]);
      }
      return toStream([
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "text-1" },
        { type: "text-delta", id: "text-1", delta: "Final answer." },
        { type: "text-end", id: "text-1" },
        {
          type: "finish",
          finishReason: { unified: "stop", raw: "stop" },
          usage: STEP_USAGE,
        },
      ]);
    },
  });

const userMessage: ModelMessage = { role: "user", content: "Найди новости" };

describe("prepareFinalStep", () => {
  it("leaves every step before the last one alone", () => {
    // Arrange
    const messages = [userMessage];

    // Act
    const settings = prepareFinalStep({
      stepNumber: STEP_LIMIT - 2,
      stepLimit: STEP_LIMIT,
      messages,
    });

    // Assert
    expect(settings).toEqual({});
  });

  it("ends the last step's prompt with a user reminder and offers no tools", () => {
    // Arrange
    const messages = [userMessage];

    // Act
    const settings = prepareFinalStep({
      stepNumber: STEP_LIMIT - 1,
      stepLimit: STEP_LIMIT,
      messages,
    });

    // Assert
    expect(settings.activeTools).toEqual([]);
    expect(settings.messages?.at(-1)).toEqual({
      role: "user",
      content: FINAL_ANSWER_REMINDER,
    });
  });

  it("does not mutate the messages the SDK passed in", () => {
    // Arrange
    const messages = [userMessage];

    // Act
    prepareFinalStep({
      stepNumber: STEP_LIMIT - 1,
      stepLimit: STEP_LIMIT,
      messages,
    });

    // Assert
    expect(messages).toEqual([userMessage]);
  });

  it("asks for the answer in the user's language", () => {
    expect(FINAL_ANSWER_REMINDER).toMatch(MENTIONS_LANGUAGE);
  });
});

describe("a turn that calls tools on every step", () => {
  const runTurn = async () => {
    const calls: LanguageModelV4CallOptions[] = [];
    const result = streamText({
      model: buildToolHungryModel(calls),
      messages: [userMessage],
      tools: {
        [TOOL_NAME]: tool({
          description: "Search the web",
          inputSchema: z.object({}),
          execute: async () => ({ results: [] }),
        }),
      },
      stopWhen: isStepCount(STEP_LIMIT),
      prepareStep: ({ stepNumber, messages }) =>
        prepareFinalStep({ stepNumber, stepLimit: STEP_LIMIT, messages }),
    });
    const text = await result.text;
    return { calls, text };
  };

  it("never sends a prompt that ends with a model turn (Gemini refuses it)", async () => {
    // Act
    const { calls } = await runTurn();

    // Assert
    expect(calls).toHaveLength(STEP_LIMIT);
    for (const call of calls) {
      expect(call.prompt.at(-1)?.role).not.toBe("assistant");
    }
  });

  it("runs the last step without tools and ends with an answer", async () => {
    // Act
    const { calls, text } = await runTurn();

    // Assert
    const lastCall = calls.at(-1);
    expect(lastCall?.tools ?? []).toEqual([]);
    expect(lastCall?.prompt.at(-1)).toMatchObject({
      role: "user",
      content: [{ type: "text", text: FINAL_ANSWER_REMINDER }],
    });
    expect(text).toBe("Final answer.");
  });
});
