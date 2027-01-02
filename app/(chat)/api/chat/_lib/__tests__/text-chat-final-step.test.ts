import type {
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import type { ChatTurnContext, StreamWriter } from "../context";
import { FINAL_ANSWER_REMINDER } from "../final-step";
import { createTurnAbort } from "../turn-abort";
import { createTurnSettlement } from "../turn-lifecycle";

// Drives the real text-turn handler to its step limit, to pin what the last
// step's request carries for an Anthropic or OpenAI model and for any other one.

const { modelHolder } = vi.hoisted(() => ({
  modelHolder: { current: undefined as MockLanguageModelV4 | undefined },
}));

vi.mock("server-only", () => ({}));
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

const STEP_LIMIT = 3;

const STEP_USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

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

/** Calls the calculator whenever it may, and answers only when it may not. */
const buildToolHungryModel = (calls: LanguageModelV4CallOptions[]) =>
  new MockLanguageModelV4({
    provider: "test-provider",
    modelId: "test-model",
    doStream: (options: LanguageModelV4CallOptions) => {
      calls.push(options);
      const mayCallTools =
        (options.tools ?? []).length > 0 && options.toolChoice?.type !== "none";
      if (mayCallTools) {
        return toStream([
          { type: "stream-start", warnings: [] },
          {
            type: "tool-call",
            toolCallId: `call-${calls.length}`,
            toolName: "calculator",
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

const buildContext = (model: string): ChatTurnContext => {
  const message = {
    id: "message-1",
    role: "user",
    parts: [{ type: "text", text: "What is the answer?" }],
  } as ChatMessage;

  return {
    session: { user: { id: "user-1" } },
    userId: "user-1",
    chatId: "chat-1",
    streamId: "stream-1",
    turnId: "turn-1",
    model,
    thinkingSetting: undefined,
    message,
    uiMessages: [message],
    stepLimit: STEP_LIMIT,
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

const runTurn = async (model: string) => {
  const calls: LanguageModelV4CallOptions[] = [];
  modelHolder.current = buildToolHungryModel(calls);
  const ctx = buildContext(model);
  const writer = { write: vi.fn(), merge: vi.fn() } as unknown as StreamWriter;
  await runTextChat(ctx, writer);
  await ctx.turnSettlement.promise;
  return calls;
};

describe("the last step of a text turn that reaches its step limit", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
  });

  it.each(["sonnet-5.6", "gpt-6.2-sol"])(
    "keeps the tools and forbids calling them for %s",
    async (model) => {
      // Act
      const calls = await runTurn(model);

      // Assert
      expect(calls).toHaveLength(STEP_LIMIT);
      const lastCall = calls.at(-1);
      expect(calls[0].tools?.length).toBeGreaterThan(0);
      for (const call of calls) {
        expect(call.tools).toEqual(calls[0].tools);
      }
      expect(lastCall?.toolChoice).toEqual({ type: "none" });
      expect(lastCall?.prompt.at(-1)).toMatchObject({
        role: "user",
        content: [{ type: "text", text: FINAL_ANSWER_REMINDER }],
      });
    }
  );

  it("sends no tools for a model of another provider", async () => {
    // Act
    const calls = await runTurn("gemini-3.8-flash");

    // Assert
    expect(calls).toHaveLength(STEP_LIMIT);
    expect(calls[0].tools?.length).toBeGreaterThan(0);
    expect(calls.at(-1)?.tools ?? []).toEqual([]);
    expect(calls.at(-1)?.toolChoice).not.toEqual({ type: "none" });
  });
});
