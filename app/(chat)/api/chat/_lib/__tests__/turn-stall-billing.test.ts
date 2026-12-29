import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/types";
import type { TurnSlot } from "@/server/modules/billing/turn-slots";
import type { ChatTurnContext, StreamWriter } from "../context";
import { createTurnAbort } from "../turn-abort";
import { createTurnSettlement } from "../turn-lifecycle";

const {
  chargeUsageSafeMock,
  streamTextMock,
  attachOfficeContentMock,
  computeAbortedMock,
  computeErroredMock,
  isNonReasoningModel,
  supportsToolCallingMock,
} = vi.hoisted(() => ({
  chargeUsageSafeMock: vi.fn(),
  streamTextMock: vi.fn(),
  attachOfficeContentMock: vi.fn(),
  computeAbortedMock: vi.fn(),
  computeErroredMock: vi.fn(),
  isNonReasoningModel: { value: true },
  supportsToolCallingMock: vi.fn(),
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
  chargeUsageSafe: chargeUsageSafeMock,
}));

// Text handler dependencies.
vi.mock("ai", () => ({
  convertToModelMessages: async () => [],
  isStepCount: () => () => false,
  streamText: streamTextMock,
  toUIMessageStream: () => new ReadableStream(),
}));
vi.mock("@/lib/ai/office-extract", () => ({
  attachOfficeContentForModel: attachOfficeContentMock,
}));
vi.mock("@/lib/ai/text-attachments", () => ({
  attachTextContentForModel: async (messages: unknown) => messages,
}));
vi.mock("@/lib/ai/models", () => ({
  getProviderOptions: vi.fn(),
  isAutoReasoning: () => false,
  isCertainlyNonReasoningModel: () => isNonReasoningModel.value,
  isGoogleModel: () => false,
  isReasoningModelId: () => false,
  supportsPdfInput: () => true,
  supportsThinkingConfig: () => false,
  supportsToolCalling: supportsToolCallingMock,
  normalizeAspectRatio: (aspectRatio?: string) => aspectRatio,
}));
vi.mock("@/lib/ai/prompts", () => ({
  buildContextMessage: () => null,
  systemPrompt: () => "system",
}));
vi.mock("@/lib/ai/providers", () => ({
  myProvider: { languageModel: () => ({ modelId: "text-model" }) },
}));
vi.mock("@/lib/ai/resolve-latest-image", () => ({
  resolveLatestImageUrl: vi.fn(),
}));
vi.mock("@/lib/ai/tools/ask-user", () => ({ askUser: {} }));
vi.mock("@/lib/ai/tools/calculator", () => ({ calculator: {} }));
vi.mock("@/lib/ai/tools/extract-url", () => ({ extractUrl: vi.fn() }));
vi.mock("@/lib/ai/tools/generate-csv", () => ({ generateCsv: vi.fn() }));
vi.mock("@/lib/ai/tools/generate-pptx", () => ({ generatePptx: vi.fn() }));
vi.mock("@/lib/ai/tools/generate-docx", () => ({ generateDocx: vi.fn() }));
vi.mock("@/lib/ai/tools/generate-image", () => ({ generateImage: vi.fn() }));
vi.mock("@/lib/ai/tools/generate-markdown", () => ({
  generateMarkdown: vi.fn(),
}));
vi.mock("@/lib/ai/tools/generate-pdf", () => ({ generatePdf: vi.fn() }));
vi.mock("@/lib/ai/tools/generate-txt", () => ({ generateTxt: vi.fn() }));
vi.mock("@/lib/ai/tools/web-search", () => ({ webSearch: vi.fn() }));
vi.mock("@/server/env", () => ({
  isGeminiSignatureDebugEnabled: false,
  isProductionEnvironment: false,
}));
vi.mock("@/app/(chat)/api/chat/_lib/usage", () => ({
  computeAbortedTurnUsage: computeAbortedMock,
  computeErroredTurnUsage: computeErroredMock,
  createInFlightStepTracker: () => ({
    onChunk: vi.fn(),
    reset: vi.fn(),
    outputText: () => "",
    pendingToolCalls: () => 0,
    hasPendingTool: () => false,
  }),
  getTokenlensCatalog: vi.fn(),
  mergeUsage: () => ({}),
  sumGatewayCostUsd: () => 0,
  usageChargeUsd: () => 0.01,
}));

import { runTextChat } from "../handlers/text-chat";
import { runHoldingTurnSlot } from "../turn-slot";
import { STALL_FIRST_CHUNK_MS, STALL_GAP_MS } from "../turn-watchdog";

type TurnCallbacks = {
  onChunk: (event: { chunk: { type: string; text?: string } }) => void;
  onStepEnd: (step: unknown) => void;
  onAbort: () => void;
};

const buildContext = (): ChatTurnContext =>
  ({
    session: { user: { id: "user-1" } },
    userId: "user-1",
    chatId: "chat-1",
    model: "test-model",
    message: { id: "m1", role: "user", parts: [] } as unknown as ChatMessage,
    uiMessages: [],
    stepLimit: 5,
    requestHints: {},
    projectContext: null,
    imageUsageAccumulator: {
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCost: 0,
      generationCount: 0,
    },
    lastUsage: {},
    turnAbort: createTurnAbort(),
    turnSettlement: createTurnSettlement(),
  }) as unknown as ChatTurnContext;

const buildWriter = (): StreamWriter =>
  ({ write: vi.fn(), merge: vi.fn() }) as unknown as StreamWriter;

const flush = () => vi.advanceTimersByTimeAsync(0);

/** Run the text handler under a held slot and return the SDK callbacks. */
async function startTurn() {
  const ctx = buildContext();
  const release = vi.fn(() => Promise.resolve());
  const slot: TurnSlot = { release, whenReleased: Promise.resolve() };
  await runHoldingTurnSlot({
    mode: "text",
    ctx,
    slot,
    run: () => runTextChat(ctx, buildWriter()),
  });
  const [callbacks] = streamTextMock.mock.calls[0] as [TurnCallbacks];
  return { ctx, release, callbacks };
}

const chunk = () => ({ chunk: { type: "text-delta", text: "x" } });

describe("a stalled text turn", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    isNonReasoningModel.value = true;
    supportsToolCallingMock.mockReturnValue(false);
    attachOfficeContentMock.mockImplementation(async (messages) => messages);
    chargeUsageSafeMock.mockResolvedValue(undefined);
    computeAbortedMock.mockReturnValue({ aborted: true });
    computeErroredMock.mockReturnValue({ errored: true });
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    streamTextMock.mockReturnValue({
      consumeStream: () => new Promise<void>(vi.fn()),
      stream: new ReadableStream(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("charges the finished steps only, with no estimate, and frees the slot", async () => {
    const { ctx, release, callbacks } = await startTurn();
    callbacks.onChunk(chunk());
    callbacks.onStepEnd({ id: "step-1" });
    callbacks.onStepEnd({ id: "step-2" });
    callbacks.onChunk(chunk());

    await vi.advanceTimersByTimeAsync(STALL_GAP_MS);
    expect(ctx.turnAbort.stopReason).toBe("stalled");
    callbacks.onAbort();
    await flush();

    expect(computeAbortedMock).not.toHaveBeenCalled();
    expect(computeErroredMock).toHaveBeenCalledTimes(1);
    expect(computeErroredMock.mock.calls[0][0].steps).toEqual([
      { id: "step-1" },
      { id: "step-2" },
    ]);
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock.mock.calls[0][0].description).toBe(
      "Chat completion (stalled)"
    );
    expect(ctx.turnOutcome).toBe("aborted");
    expect(release).toHaveBeenCalledTimes(1);
    expect(ctx.silenceStats?.longestSilenceMs).toBeGreaterThanOrEqual(
      STALL_GAP_MS
    );
  });

  it("charges nothing when the first step hung and nothing finished", async () => {
    const { ctx, release, callbacks } = await startTurn();

    await vi.advanceTimersByTimeAsync(STALL_FIRST_CHUNK_MS);
    expect(ctx.turnAbort.stopReason).toBe("stalled");
    callbacks.onAbort();
    await flush();

    expect(computeErroredMock).not.toHaveBeenCalled();
    expect(computeAbortedMock).not.toHaveBeenCalled();
    expect(chargeUsageSafeMock).not.toHaveBeenCalled();
    expect(ctx.turnOutcome).toBe("aborted");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("has no first-chunk limit for a model that may reason", async () => {
    isNonReasoningModel.value = false;
    const { ctx } = await startTurn();

    await vi.advanceTimersByTimeAsync(STALL_FIRST_CHUNK_MS * 2);

    expect(ctx.turnAbort.stopReason).toBeUndefined();
  });

  it("still charges a user stop with the estimate", async () => {
    const { ctx, callbacks } = await startTurn();
    callbacks.onChunk(chunk());
    ctx.turnAbort.requestAbort();
    callbacks.onAbort();
    await flush();

    expect(computeAbortedMock).toHaveBeenCalledTimes(1);
    expect(computeErroredMock).not.toHaveBeenCalled();
    expect(chargeUsageSafeMock.mock.calls[0][0].description).toBe(
      "Chat completion (stopped)"
    );
  });

  it("bills finished steps only when a stall comes first and the user stops after", async () => {
    const { ctx, callbacks } = await startTurn();
    callbacks.onChunk(chunk());
    callbacks.onStepEnd({ id: "step-1" });
    callbacks.onChunk(chunk());

    await vi.advanceTimersByTimeAsync(STALL_GAP_MS);
    ctx.turnAbort.requestAbort();
    callbacks.onAbort();
    await flush();

    expect(ctx.turnAbort.stopReason).toBe("stalled");
    expect(computeAbortedMock).not.toHaveBeenCalled();
    expect(computeErroredMock.mock.calls[0][0].steps).toEqual([
      { id: "step-1" },
    ]);
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
  });

  it("charges the estimate when the user stops before the stall timer fires", async () => {
    const { ctx, callbacks } = await startTurn();
    callbacks.onChunk(chunk());
    ctx.turnAbort.requestAbort();

    await vi.advanceTimersByTimeAsync(STALL_GAP_MS);
    callbacks.onAbort();
    await flush();

    expect(ctx.turnAbort.stopReason).toBe("user");
    expect(computeAbortedMock).toHaveBeenCalledTimes(1);
    expect(computeErroredMock).not.toHaveBeenCalled();
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
  });

  it("enforces for a tool-less non-reasoning model", async () => {
    const { ctx } = await startTurn();

    expect(ctx.silenceStats?.mode).toBe("enforce");
  });

  it("only observes a tool-capable model, even a non-reasoning one", async () => {
    supportsToolCallingMock.mockReturnValue(true);
    const { ctx, callbacks } = await startTurn();
    callbacks.onChunk(chunk());

    await vi.advanceTimersByTimeAsync(STALL_GAP_MS * 3);

    expect(ctx.silenceStats?.mode).toBe("observe");
    expect(ctx.silenceStats?.wouldStall).toBe(true);
    expect(ctx.turnAbort.stopReason).toBeUndefined();
  });
});
