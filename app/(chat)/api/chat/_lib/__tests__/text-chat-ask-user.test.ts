import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import type { ChatTurnContext, StreamWriter } from "../context";
import { createTurnAbort } from "../turn-abort";
import { createTurnSettlement } from "../turn-lifecycle";

// Drives the real text-turn handler: a question card ends the turn, so the
// model is called once, the turn is charged once and it settles.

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

import { chargeUsageSafe } from "../charge";
import { runTextChat } from "../handlers/text-chat";

const STEP_USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

const QUESTIONS = {
  questions: [{ question: "For whom?", options: [{ label: "Colleagues" }] }],
};

/** A first step that asks; any later one would answer in text. */
const ASKING_STEP: LanguageModelV4StreamPart[] = [
  { type: "stream-start", warnings: [] },
  {
    type: "tool-call",
    toolCallId: "call-ask",
    toolName: "askUser",
    input: JSON.stringify(QUESTIONS),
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
  { type: "text-delta", id: "text-1", delta: "I went on." },
  { type: "text-end", id: "text-1" },
  {
    type: "finish",
    finishReason: { unified: "stop", raw: "stop" },
    usage: STEP_USAGE,
    providerMetadata: { gateway: { cost: "0.001" } },
  },
];

const buildAskingModel = () => {
  let callCount = 0;

  return new MockLanguageModelV4({
    provider: "test-provider",
    modelId: "test-model",
    doStream: () => {
      callCount += 1;
      const parts = callCount === 1 ? ASKING_STEP : TEXT_STEP;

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

const buildContext = (): ChatTurnContext => {
  const message = {
    id: "message-1",
    role: "user",
    parts: [{ type: "text", text: "Write a letter" }],
  } as ChatMessage;

  return {
    session: { user: { id: "user-1" } },
    userId: "user-1",
    chatId: "chat-1",
    streamId: "stream-1",
    turnId: "turn-1",
    model: "sonnet-5.6",
    thinkingSetting: undefined,
    message,
    uiMessages: [message],
    stepLimit: 5,
    requestHints: {},
    projectContext: null,
    canAskQuestions: true,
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

describe("a text turn that shows a question card", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
  });

  it("ends there: one model call, one charge, settled", async () => {
    // Arrange
    const model = buildAskingModel();
    modelHolder.current = model;
    const ctx = buildContext();
    const writer = {
      write: vi.fn(),
      merge: vi.fn(),
    } as unknown as StreamWriter;

    // Act
    await runTextChat(ctx, writer);
    await ctx.turnSettlement.promise;

    // Assert
    expect(model.doStreamCalls).toHaveLength(1);
    expect(chargeUsageSafe).toHaveBeenCalledOnce();
  });
});
