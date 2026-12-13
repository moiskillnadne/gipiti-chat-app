import type {
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { streamText, tool } from "ai";
import { MockLanguageModelV3, MockLanguageModelV4 } from "ai/test";
import { vi } from "vitest";
import { z } from "zod";

import { TOKENLENS_TEST_MODEL_ID } from "./tokenlens-catalog";

/** Step 1 (the tool call). Cache reads and reasoning are both non-zero. */
export const STEP_ONE_USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 1000, noCache: 700, cacheRead: 300, cacheWrite: 0 },
  outputTokens: { total: 200, text: 120, reasoning: 80 },
};

/** Step 2 (the answer). Clearly different from step 1. */
export const STEP_TWO_USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 2000, noCache: 1200, cacheRead: 800, cacheWrite: 0 },
  outputTokens: { total: 500, text: 350, reasoning: 150 },
};

export const TEST_TOOL_NAME = "calculator";

/** A tool that returns at once, so the turn goes on to its second step. */
export const buildInstantTool = () =>
  tool({
    description: "Test tool",
    inputSchema: z.object({}),
    execute: async () => ({ result: 42 }),
  });

type TwoStepModelOptions = {
  /** Gateway `cost` of step 1 and step 2; omitted means the gateway reports none. */
  gatewayCosts?: readonly [string, string];
};

const gatewayMetadata = (cost: string | undefined) =>
  cost === undefined ? undefined : { gateway: { cost } };

const buildStreamParts = (
  parts: LanguageModelV3StreamPart[]
): { stream: ReadableStream<LanguageModelV3StreamPart> } => ({
  stream: new ReadableStream<LanguageModelV3StreamPart>({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(part);
      }
      controller.close();
    },
  }),
});

/** A model that calls the test tool in step 1 and answers in step 2. */
export const buildTwoStepModel = ({
  gatewayCosts,
}: TwoStepModelOptions = {}): MockLanguageModelV3 =>
  new MockLanguageModelV3({
    provider: "test-provider",
    modelId: TOKENLENS_TEST_MODEL_ID,
    doStream: [
      buildStreamParts([
        { type: "stream-start", warnings: [] },
        {
          type: "tool-call",
          toolCallId: "call-1",
          toolName: TEST_TOOL_NAME,
          input: "{}",
        },
        {
          type: "finish",
          finishReason: { unified: "tool-calls", raw: "tool_calls" },
          usage: STEP_ONE_USAGE,
          providerMetadata: gatewayMetadata(gatewayCosts?.[0]),
        },
      ]),
      buildStreamParts([
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "text-1" },
        { type: "text-delta", id: "text-1", delta: "The answer is 42." },
        { type: "text-end", id: "text-1" },
        {
          type: "finish",
          finishReason: { unified: "stop", raw: "stop" },
          usage: STEP_TWO_USAGE,
          providerMetadata: gatewayMetadata(gatewayCosts?.[1]),
        },
      ]),
    ],
  });

/** What a provider reports when it failed before counting tokens. */
export const EMPTY_USAGE: LanguageModelV3Usage = {
  inputTokens: {
    total: undefined,
    noCache: undefined,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: undefined, text: undefined, reasoning: undefined },
};

/** Step 1 as in `buildTwoStepModel` (tool call, gateway cost "0.0125"). */
const stepOnePartsWithCost = (): LanguageModelV3StreamPart[] => [
  { type: "stream-start", warnings: [] },
  {
    type: "tool-call",
    toolCallId: "call-1",
    toolName: TEST_TOOL_NAME,
    input: "{}",
  },
  {
    type: "finish",
    finishReason: { unified: "tool-calls", raw: "tool_calls" },
    usage: STEP_ONE_USAGE,
    providerMetadata: gatewayMetadata("0.0125"),
  },
];

/** Step 1 succeeds (cost 0.0125); the request of step 2 is rejected. */
export const buildStepTwoRequestFailsModel = (): MockLanguageModelV3 => {
  let callCount = 0;
  return new MockLanguageModelV3({
    provider: "test-provider",
    modelId: TOKENLENS_TEST_MODEL_ID,
    doStream: () => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve(buildStreamParts(stepOnePartsWithCost()));
      }
      return Promise.reject(
        new Error("Requests ending with a model turn are not supported.")
      );
    },
  });
};

/** Step 1 succeeds (cost 0.0125); step 2 has an error part, then an error finish. */
export const buildStepTwoErrorPartModel = (): MockLanguageModelV3 =>
  new MockLanguageModelV3({
    provider: "test-provider",
    modelId: TOKENLENS_TEST_MODEL_ID,
    doStream: [
      buildStreamParts(stepOnePartsWithCost()),
      buildStreamParts([
        { type: "stream-start", warnings: [] },
        { type: "error", error: new Error("provider failed") },
        {
          type: "finish",
          finishReason: { unified: "error", raw: undefined },
          usage: EMPTY_USAGE,
        },
      ]),
    ],
  });

const buildStreamPartsV4 = (
  parts: LanguageModelV4StreamPart[]
): { stream: ReadableStream<LanguageModelV4StreamPart> } => ({
  stream: new ReadableStream<LanguageModelV4StreamPart>({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(part);
      }
      controller.close();
    },
  }),
});

/**
 * The same two-step turn on a V4 model (the native path of the AI SDK 7), with
 * the same usage numbers and gateway costs as `buildTwoStepModel`.
 */
export const buildTwoStepModelV4 = ({
  gatewayCosts,
}: TwoStepModelOptions = {}): MockLanguageModelV4 =>
  new MockLanguageModelV4({
    provider: "test-provider",
    modelId: TOKENLENS_TEST_MODEL_ID,
    doStream: [
      buildStreamPartsV4([
        { type: "stream-start", warnings: [] },
        {
          type: "tool-call",
          toolCallId: "call-1",
          toolName: TEST_TOOL_NAME,
          input: "{}",
        },
        {
          type: "finish",
          finishReason: { unified: "tool-calls", raw: "tool_calls" },
          usage: STEP_ONE_USAGE,
          providerMetadata: gatewayMetadata(gatewayCosts?.[0]),
        },
      ]),
      buildStreamPartsV4([
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "text-1" },
        { type: "text-delta", id: "text-1", delta: "The answer is 42." },
        { type: "text-end", id: "text-1" },
        {
          type: "finish",
          finishReason: { unified: "stop", raw: "stop" },
          usage: STEP_TWO_USAGE,
          providerMetadata: gatewayMetadata(gatewayCosts?.[1]),
        },
      ]),
    ],
  });

/** Runs the two-step turn through the real `streamText` and returns its steps. */
export const runTwoStepTurn = async (options: TwoStepModelOptions = {}) => {
  const result = streamText({
    model: buildTwoStepModel(options),
    prompt: "What is the answer?",
    tools: { [TEST_TOOL_NAME]: buildInstantTool() },
    stopWhen: ({ steps }) => steps.length >= 2,
    onError: vi.fn(),
  });
  await result.consumeStream();
  return await result.steps;
};
