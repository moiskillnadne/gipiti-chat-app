import { APICallError, type LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import type { ChatTurnContext, StreamWriter } from "../context";
import { createTurnAbort } from "../turn-abort";
import { createTurnSettlement } from "../turn-lifecycle";

// Drives the real text-turn handler over a tool step: what each of the two model
// requests carries when the turn asks Claude for titles of its thoughts.

const { modelHolder, retries } = vi.hoisted(() => ({
  modelHolder: { current: undefined as MockLanguageModelV4 | undefined },
  retries: { max: 0 },
}));

// The app allows no retries today; one test raises the limit to see what a
// retried request would carry.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/sdk-retries", () => ({
  get CHAT_TURN_MAX_RETRIES() {
    return retries.max;
  },
}));

vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: vi.fn(async () => false),
}));
vi.mock("@/server/modules/integrations/find-tools", () => ({
  findTools: vi.fn(),
}));
vi.mock("@/server/modules/integrations/call-tool", () => ({
  callIntegrationTool: vi.fn(),
}));
vi.mock(
  "@/server/modules/projects/file-text/read-project-file-content",
  () => ({ readProjectFileContent: vi.fn() })
);
vi.mock("@/app/(chat)/api/chat/_lib/charge", () => ({
  chargeUsageSafe: vi.fn(),
}));

// Both modules import `server-only`; with no attachments they change nothing.
vi.mock("@/lib/ai/office-extract", () => ({
  attachOfficeContentForModel: async (messages: unknown) => messages,
}));
vi.mock("@/lib/ai/text-attachments", () => ({
  attachTextContentForModel: async (messages: unknown) => messages,
}));

// The turn talks to the mock model that the test put in the holder.
vi.mock("@/lib/ai/providers", () => ({
  myProvider: {
    languageModel: () => {
      if (!modelHolder.current) {
        throw new Error("The test did not set a model");
      }
      return modelHolder.current;
    },
  },
}));

// One trivial tool named `calculator`; the other tools are never called.
vi.mock("@/lib/ai/tools/calculator", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { calculator: buildInstantTool() };
});
vi.mock("@/lib/ai/tools/extract-url", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { extractUrl: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/generate-csv", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { generateCsv: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/generate-pptx", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { generatePptx: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/generate-docx", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { generateDocx: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/generate-image", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { generateImage: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/generate-markdown", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { generateMarkdown: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/generate-pdf", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { generatePdf: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/generate-txt", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { generateTxt: () => buildInstantTool() };
});
vi.mock("@/lib/ai/tools/web-search", async () => {
  const { buildInstantTool } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/two-step-turn"
  );
  return { webSearch: () => buildInstantTool() };
});

// `usage.ts` fetches the catalog through this function; TokenLens itself
// (`tokenlens/helpers`) stays real.
vi.mock("tokenlens/fetch", async () => {
  const { TOKENLENS_TEST_CATALOG: catalog } = await import(
    "@/app/(chat)/api/chat/_lib/__tests__/fixtures/tokenlens-catalog"
  );
  return { fetchModels: async () => catalog };
});

import { runTextChat } from "../handlers/text-chat";

const STEP_USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

const TOOL_STEP: LanguageModelV4StreamPart[] = [
  { type: "stream-start", warnings: [] },
  {
    type: "tool-call",
    toolCallId: "call-1",
    toolName: "calculator",
    input: "{}",
  },
  {
    type: "finish",
    finishReason: { unified: "tool-calls", raw: "tool_calls" },
    usage: STEP_USAGE,
    providerMetadata: { gateway: { cost: "0.001" } },
  },
];

const TEXT_STEP: LanguageModelV4StreamPart[] = [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "text-1" },
  { type: "text-delta", id: "text-1", delta: "Done." },
  { type: "text-end", id: "text-1" },
  {
    type: "finish",
    finishReason: { unified: "stop", raw: "stop" },
    usage: STEP_USAGE,
    providerMetadata: { gateway: { cost: "0.001" } },
  },
];

/** A tool step, then text; optionally the very first request fails first. */
const buildTwoStepModel = (hasFailingStart: boolean): MockLanguageModelV4 => {
  let callCount = 0;
  let hasFailed = false;

  return new MockLanguageModelV4({
    provider: "test-provider",
    modelId: "test-model",
    doStream: () => {
      if (hasFailingStart && !hasFailed) {
        hasFailed = true;
        return Promise.reject(
          new APICallError({
            message: "Overloaded",
            url: "https://gateway.test",
            requestBodyValues: {},
            statusCode: 529,
            isRetryable: true,
            responseHeaders: { "retry-after-ms": "0" },
          })
        );
      }
      callCount += 1;
      const parts = callCount === 1 ? TOOL_STEP : TEXT_STEP;

      return Promise.resolve({
        stream: new ReadableStream<LanguageModelV4StreamPart>({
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
};

const buildContext = (isThoughtTitlesEnabled: boolean): ChatTurnContext => {
  const message = {
    id: "message-1",
    role: "user",
    parts: [{ type: "text", text: "Count it" }],
  } as ChatMessage;

  return {
    session: { user: { id: "user-1" } },
    userId: "user-1",
    chatId: "chat-1",
    streamId: "stream-1",
    turnId: "turn-1",
    model: "sonnet-5.6",
    thinkingSetting: { type: "effort", value: "low" },
    isThoughtTitlesEnabled,
    message,
    uiMessages: [message],
    stepLimit: 5,
    requestHints: {},
    projectContext: null,
    imageGenSetting: undefined,
    imageUsageAccumulator: {
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCost: 0,
      generationCount: 0,
    },
    lastUsage: {},
    turnAbort: createTurnAbort(),
    turnSettlement: createTurnSettlement(),
  } as unknown as ChatTurnContext;
};

type TurnSetup = {
  isThoughtTitlesEnabled: boolean;
  stepLimit?: number;
  hasFailingStart?: boolean;
};

const runTurn = async ({
  isThoughtTitlesEnabled,
  stepLimit = 5,
  hasFailingStart = false,
}: TurnSetup) => {
  const model = buildTwoStepModel(hasFailingStart);
  modelHolder.current = model;
  const ctx = { ...buildContext(isThoughtTitlesEnabled), stepLimit };
  const writer = {
    write: vi.fn(),
    merge: vi.fn(),
  } as unknown as StreamWriter;

  await runTextChat(ctx, writer);
  await ctx.turnSettlement.promise;

  return model.doStreamCalls;
};

const TITLE_REQUEST = {
  anthropic: {
    effort: "low",
    thinking: { type: "adaptive", display: "titles" },
  },
  headers: { "anthropic-beta": "thinking-display-titles-2026-12-01" },
};

const pickTitleParts = ({
  providerOptions,
  headers,
}: MockLanguageModelV4["doStreamCalls"][number]) => ({
  anthropic: providerOptions?.anthropic,
  headers,
});

describe("a text turn with Claude's thought titles", () => {
  beforeEach(() => {
    retries.max = 0;
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });

  it("sends the option, the effort and the beta header on every step", async () => {
    const calls = await runTurn({ isThoughtTitlesEnabled: true });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(pickTitleParts(call)).toStrictEqual(TITLE_REQUEST);
    }
  });

  it("keeps both on a forced last step", async () => {
    const calls = await runTurn({
      isThoughtTitlesEnabled: true,
      stepLimit: 2,
    });

    expect(calls).toHaveLength(2);
    expect(calls[1]?.toolChoice).toStrictEqual({ type: "none" });
    for (const call of calls) {
      expect(pickTitleParts(call)).toStrictEqual(TITLE_REQUEST);
    }
  });

  it("keeps both on a retried request", async () => {
    retries.max = 1;

    const calls = await runTurn({
      isThoughtTitlesEnabled: true,
      hasFailingStart: true,
    });

    // The failed request, its retry and the step after the tool.
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(pickTitleParts(call)).toStrictEqual(TITLE_REQUEST);
    }
  });

  it("sends neither with the flag off", async () => {
    const calls = await runTurn({ isThoughtTitlesEnabled: false });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.providerOptions?.anthropic).toStrictEqual({ effort: "low" });
      expect(call.headers).toBeUndefined();
    }
  });
});
