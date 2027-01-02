import type {
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { consumeStream, createUIMessageStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";
import {
  createMemorySpendBackend,
  createTurnSpendLedger,
  type TurnSpendLedger,
} from "@/server/modules/billing/turn-spend";

import type { ChatTurnContext, StreamWriter } from "../context";
import { FINAL_ANSWER_REMINDER, LOW_BALANCE_FINAL_NOTE } from "../final-step";
import { createTurnAbort } from "../turn-abort";
import { createTurnBudget, type TurnBudget } from "../turn-budget";
import { createTurnSettlement } from "../turn-lifecycle";

// Drives the real text-turn handler with a turn budget, to pin what a balance
// that is running out changes in the request and in the answer, and that a
// rich one changes nothing.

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
const { saveMessagesMock, saveReplacingAnswersMock, QUESTION_AT } = vi.hoisted(
  () => ({
    saveMessagesMock: vi.fn(),
    saveReplacingAnswersMock: vi.fn(),
    QUESTION_AT: new Date("2027-01-01T10:00:00Z"),
  })
);
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: saveMessagesMock,
}));
vi.mock("@/server/modules/chat/queries/save-replacing-answers", () => ({
  saveReplacingAnswers: saveReplacingAnswersMock,
}));
vi.mock("@/server/modules/chat/queries/get-message-created-at", () => ({
  getMessageCreatedAt: async () => QUESTION_AT,
}));
vi.mock("@/server/modules/chat/queries/update-chat-last-context-by-id", () => ({
  updateChatLastContextById: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queue-unsaved-message-blobs", () => ({
  queueUnsavedMessageBlobs: vi.fn(),
}));
vi.mock("@/app/(chat)/api/chat/_lib/charge", () => ({
  chargeUsageSafe: vi.fn(),
}));

// The real balance and FX reads open a database; the tests inject their own.
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/billing/fx", () => ({ getCurrencyPricing: vi.fn() }));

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
import { persistAssistantTurn } from "../persist-assistant-turn";

const STEP_LIMIT = 4;
const STEP_COST_USD = "0.1";
const ANTHROPIC_MODEL = "sonnet-5.6";
/** A model whose tools are removed, not forbidden, on the last step. */
const TOOL_DROPPING_MODEL = "gemini-3.8-flash";
const CUT_NOTICE_PATTERN = /Ответ обрезан.*\(\/account\)/;

const STEP_USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

type ModelBehaviour = {
  /** Call a tool even when the step may not. */
  isStubborn?: boolean;
  /** How the step that answers ends. */
  answerFinish?: "stop" | "length";
  /** Replaces the whole model stream. */
  respond?: (
    options: LanguageModelV4CallOptions
  ) => ReadableStream<LanguageModelV4StreamPart>;
};

const toStream = (
  parts: LanguageModelV4StreamPart[]
): ReadableStream<LanguageModelV4StreamPart> =>
  new ReadableStream<LanguageModelV4StreamPart>({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(part);
      }
      controller.close();
    },
  });

const finishPart = (
  unified: "stop" | "length" | "tool-calls"
): LanguageModelV4StreamPart => ({
  type: "finish",
  finishReason: { unified, raw: unified },
  usage: STEP_USAGE,
  providerMetadata: { gateway: { cost: STEP_COST_USD } },
});

/** Calls the calculator whenever it may, and answers only when it may not. */
const buildToolHungryModel = (
  calls: LanguageModelV4CallOptions[],
  { isStubborn, answerFinish = "stop", respond }: ModelBehaviour
) =>
  new MockLanguageModelV4({
    provider: "test-provider",
    modelId: "test-model",
    doStream: (options: LanguageModelV4CallOptions) => {
      calls.push(options);
      if (respond) {
        return Promise.resolve({ stream: respond(options) });
      }
      const mayCallTools =
        (options.tools ?? []).length > 0 && options.toolChoice?.type !== "none";
      const parts: LanguageModelV4StreamPart[] =
        mayCallTools || isStubborn
          ? [
              {
                type: "tool-call",
                toolCallId: `call-${calls.length}`,
                toolName: "calculator",
                input: "{}",
              },
              finishPart("tool-calls"),
            ]
          : [
              { type: "text-start", id: "text-1" },
              { type: "text-delta", id: "text-1", delta: "Final answer." },
              { type: "text-end", id: "text-1" },
              finishPart(answerFinish),
            ];
      return Promise.resolve({
        stream: toStream([{ type: "stream-start", warnings: [] }, ...parts]),
      });
    },
  });

const buildContext = (
  model: string,
  turnBudget: TurnBudget | undefined,
  stepLimit: number
): ChatTurnContext => {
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
    stepLimit,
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
    turnBudget,
  } as unknown as ChatTurnContext;
};

const buildLedger = (): TurnSpendLedger =>
  createTurnSpendLedger({ backend: createMemorySpendBackend() });

/** A budget over `totalMinor` RUB kopecks, at 83 RUB per USD. */
const buildBudget = (
  totalMinor: number,
  { ledger = buildLedger(), maxOutputTokens = 128_000 } = {}
): TurnBudget =>
  createTurnBudget({
    userId: "user-1",
    chatId: "chat-1",
    claimId: "stream-1",
    ttlMs: 800_000,
    readImageSpendUsd: () => 0,
    deps: {
      getBalance: async () => ({
        currencyCode: "RUB",
        subscriptionAmount: 0,
        topupAmount: totalMinor,
        total: totalMinor,
      }),
      getCurrencyPricing: async () => ({ minorUnits: 2, fxRate: 83 }),
      readModelPrice: async () => ({
        inputUsdPerToken: 0.000_005,
        outputUsdPerToken: 0.000_05,
        maxOutputUsdPerToken: 0.000_05,
        cacheWritePremiumUsdPerToken: 0,
        cacheReadDiscountUsdPerToken: 0,
        maxOutputTokens,
      }),
      ledger,
    },
  });

type RunOptions = {
  model?: string;
  turnBudget?: TurnBudget;
  stepLimit?: number;
  behaviour?: ModelBehaviour;
  /** Called with the turn's context before it starts. */
  prepare?: (ctx: ChatTurnContext) => void;
};

/** Run one turn through a real UI message stream, as the route does. */
const runTurn = async ({
  model = ANTHROPIC_MODEL,
  turnBudget,
  stepLimit = STEP_LIMIT,
  behaviour = {},
  prepare,
}: RunOptions = {}) => {
  const calls: LanguageModelV4CallOptions[] = [];
  modelHolder.current = buildToolHungryModel(calls, behaviour);
  const ctx = buildContext(model, turnBudget, stepLimit);
  prepare?.(ctx);
  const messages: UIMessage[] = [];
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      await runTextChat(ctx, writer as StreamWriter);
    },
    onEnd: ({ responseMessage }) => {
      messages.push(responseMessage);
    },
  });
  await consumeStream({ stream });
  await ctx.turnSettlement.promise;
  const texts = (messages[0]?.parts ?? []).flatMap((part) =>
    part.type === "text" ? [part.text] : []
  );
  return { calls, texts, ctx, messages: messages as ChatMessage[] };
};

const requestOf = ({
  prompt,
  tools,
  toolChoice,
  maxOutputTokens,
  providerOptions,
}: LanguageModelV4CallOptions) => ({
  prompt,
  tools,
  toolChoice,
  maxOutputTokens,
  providerOptions,
});

const userMessage = (text: string) => ({
  role: "user",
  content: [{ type: "text", text }],
});

const forcedReminder = userMessage(
  `${FINAL_ANSWER_REMINDER} ${LOW_BALANCE_FINAL_NOTE}`
);

const cacheLog = () =>
  vi
    .mocked(console.info)
    .mock.calls.find(([label]) => label === "[chat-cache]")?.[1];

/** What other turns would see claimed by the turn under test. */
const readClaimed = async (ledger: TurnSpendLedger) => {
  const others = await ledger.claim({
    userId: "user-1",
    turnId: "probe",
    spentMicroUsd: 0,
    expectedStepMicroUsd: 0,
    ceilingStepMicroUsd: 0,
    availableMicroUsd: 0,
    ttlMs: 1000,
  });
  return others.ceilingMicroUsd;
};

describe("a text turn under a turn budget", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(vi.fn()).mockClear();
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });

  // 30 RUB is about $0.24: after a $0.10 step there is no room for two more.
  it("makes the next step final on a poor balance, keeping the tools", async () => {
    // Act
    const { calls } = await runTurn({ turnBudget: buildBudget(3000) });

    // Assert
    expect(calls).toHaveLength(2);
    expect(calls[1].tools).toEqual(calls[0].tools);
    expect(calls[1].toolChoice).toEqual({ type: "none" });
    expect(calls[1].prompt.at(-1)).toMatchObject(forcedReminder);
    expect(cacheLog()).toMatchObject({
      isBalanceForced: true,
      isFinalStepForced: false,
    });
  });

  it("sends no tools on the forced step for a model that drops them", async () => {
    const { calls } = await runTurn({
      model: TOOL_DROPPING_MODEL,
      turnBudget: buildBudget(3000),
    });

    expect(calls).toHaveLength(2);
    expect(calls[1].tools ?? []).toEqual([]);
    expect(calls[1].prompt.at(-1)).toMatchObject(forcedReminder);
  });

  it("stops after the forced step even when the model calls a tool there", async () => {
    const { calls } = await runTurn({
      model: TOOL_DROPPING_MODEL,
      turnBudget: buildBudget(3000),
      behaviour: { isStubborn: true },
    });

    expect(calls).toHaveLength(2);
  });

  it("says nothing about the balance on the step the limit ends anyway", async () => {
    const { calls } = await runTurn({
      turnBudget: buildBudget(3000),
      stepLimit: 2,
    });

    expect(calls[1].prompt.at(-1)).toMatchObject(
      userMessage(FINAL_ANSWER_REMINDER)
    );
    expect(cacheLog()).toMatchObject({
      isBalanceForced: false,
      isFinalStepForced: true,
    });
  });

  it("caps the output of each step on a low balance", async () => {
    // Act: 100 RUB is $0.803, at $50 per million; step 0 costs $0.10.
    const { calls } = await runTurn({ turnBudget: buildBudget(10_000) });

    // Assert
    expect(calls[0].maxOutputTokens).toBe(16_064);
    expect(calls[1].maxOutputTokens).toBe(14_064);
  });

  it("sends the same requests as without a budget on a rich balance", async () => {
    const unbounded = await runTurn();
    const budgeted = await runTurn({ turnBudget: buildBudget(10_000_000) });

    expect(budgeted.calls).toHaveLength(STEP_LIMIT);
    expect(budgeted.calls.map(requestOf)).toEqual(
      unbounded.calls.map(requestOf)
    );
  });

  it("appends a notice after an answer the balance cut off", async () => {
    const { texts } = await runTurn({
      turnBudget: buildBudget(10_000),
      stepLimit: 1,
      behaviour: { answerFinish: "length" },
    });

    expect(texts).toEqual([
      "Final answer.",
      expect.stringMatching(CUT_NOTICE_PATTERN),
    ]);
  });

  it.each([
    ["the answer ended by itself", "stop", 10_000],
    // 96 000 tokens are paid for, under a model maximum of 1M.
    ["only the ceiling capped it", "length", 60_000],
  ] as const)("appends no notice when %s", async (_name, finish, total) => {
    const { texts, calls } = await runTurn({
      turnBudget: buildBudget(total, { maxOutputTokens: 1_000_000 }),
      stepLimit: 1,
      behaviour: { answerFinish: finish },
    });

    expect(calls[0].maxOutputTokens).toBeDefined();
    expect(texts).toEqual(["Final answer."]);
  });

  it.each([
    ["replaces the old answer after a complete one", "stop", 1],
    ["keeps the old answer after one the balance cut", "length", 0],
  ] as const)("%s, under a sent cap", async (_name, finish, replacements) => {
    // Arrange
    saveReplacingAnswersMock.mockReset();
    const { calls, ctx, messages } = await runTurn({
      turnBudget: buildBudget(10_000),
      stepLimit: 1,
      behaviour: { answerFinish: finish },
    });
    ctx.userMessageCreatedAt = QUESTION_AT;
    ctx.replacedAnswerIds = ["old-answer"];

    // Act
    await persistAssistantTurn(ctx, messages, "text", {
      aborted: false,
      finishedAt: new Date(),
    });

    // Assert
    expect(calls[0].maxOutputTokens).toBeDefined();
    expect(saveReplacingAnswersMock).toHaveBeenCalledTimes(replacements);
  });

  describe("releases its claim", () => {
    /** Run one step and read what it had claimed while it ran. */
    const runClaiming = async (
      respond: (
        options: LanguageModelV4CallOptions,
        ctx: ChatTurnContext
      ) => ReadableStream<LanguageModelV4StreamPart>
    ) => {
      const ledger = buildLedger();
      let turn: ChatTurnContext | undefined;
      let claimedDuringTurn: Promise<number> | undefined;
      await runTurn({
        turnBudget: buildBudget(10_000, { ledger }),
        stepLimit: 1,
        prepare: (ctx) => {
          turn = ctx;
        },
        behaviour: {
          respond: (options) => {
            claimedDuringTurn = readClaimed(ledger);
            return respond(options, turn as ChatTurnContext);
          },
        },
      });
      return {
        claimedDuring: await claimedDuringTurn,
        claimedAfter: await readClaimed(ledger),
        turn,
      };
    };

    it("after a normal finish", async () => {
      const { claimedDuring, claimedAfter } = await runClaiming(() =>
        toStream([{ type: "stream-start", warnings: [] }, finishPart("stop")])
      );

      expect(claimedDuring).toBeGreaterThan(0);
      expect(claimedAfter).toBe(0);
    });

    it("after a stream error", async () => {
      const { claimedDuring, claimedAfter, turn } = await runClaiming(() =>
        toStream([
          { type: "stream-start", warnings: [] },
          { type: "error", error: new Error("provider failed") },
        ])
      );

      expect(turn?.turnOutcome).toBe("errored");
      expect(claimedDuring).toBeGreaterThan(0);
      expect(claimedAfter).toBe(0);
    });

    it("after a stop", async () => {
      const { claimedDuring, claimedAfter, turn } = await runClaiming(
        ({ abortSignal }, ctx) =>
          new ReadableStream<LanguageModelV4StreamPart>({
            start(controller) {
              abortSignal?.addEventListener("abort", () =>
                controller.error(new DOMException("Aborted", "AbortError"))
              );
              // The stop lands while the model is silent.
              setTimeout(ctx.turnAbort.requestAbort, 0);
            },
          })
      );

      expect(turn?.turnOutcome).toBe("aborted");
      expect(claimedDuring).toBeGreaterThan(0);
      expect(claimedAfter).toBe(0);
    });
  });
});
