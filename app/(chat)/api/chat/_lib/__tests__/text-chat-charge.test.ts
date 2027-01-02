import type { MockLanguageModelV3, MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PPTX_MIME_TYPE } from "@/lib/attachments/presentation-types";
import type { ChatMessage } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";

import type { ChatTurnContext, StreamWriter } from "../context";
import { createTurnAbort } from "../turn-abort";
import { createTurnSettlement } from "../turn-lifecycle";
import { TOKENLENS_TEST_MODEL_ID } from "./fixtures/tokenlens-catalog";
import {
  buildStepTwoErrorPartModel,
  buildStepTwoRequestFailsModel,
  buildTwoStepModel,
  buildTwoStepModelV4,
  STEP_ONE_USAGE,
  STEP_TWO_USAGE,
} from "./fixtures/two-step-turn";

// Drives the real text-turn handler through the real `streamText` with a
// two-step mock model (tool call, then answer). Only the edges are replaced:
// the charge, the provider lookup, the tools and the TokenLens catalog fetch.
// The usage record and the charge must not change when the AI SDK is upgraded.

const { generatePptxMock, streamTextSpy } = vi.hoisted(() => ({
  generatePptxMock: vi.fn(),
  streamTextSpy: vi.fn(),
}));

// The real `streamText`, with its options recorded.
vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: vi.fn(async () => false),
}));
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (options: Parameters<typeof actual.streamText>[0]) => {
      streamTextSpy(options);
      return actual.streamText(options);
    },
  };
});

const { chargeUsageSafeMock, summarizeCacheUsageOverride, modelHolder } =
  vi.hoisted(() => ({
    chargeUsageSafeMock: vi.fn(),
    // Set by one test to make the cache summary throw; otherwise the real one.
    summarizeCacheUsageOverride: {
      current: undefined as (() => never) | undefined,
    },
    modelHolder: {
      current: undefined as
        | MockLanguageModelV3
        | MockLanguageModelV4
        | undefined,
    },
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
vi.mock("@/app/(chat)/api/chat/_lib/usage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/app/(chat)/api/chat/_lib/usage")>();
  return {
    ...actual,
    summarizeCacheUsage: (
      ...args: Parameters<typeof actual.summarizeCacheUsage>
    ) =>
      summarizeCacheUsageOverride.current
        ? summarizeCacheUsageOverride.current()
        : actual.summarizeCacheUsage(...args),
  };
});

vi.mock("@/app/(chat)/api/chat/_lib/charge", () => ({
  chargeUsageSafe: chargeUsageSafeMock,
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
  return {
    generatePptx: (props: unknown) => {
      generatePptxMock(props);
      return buildInstantTool();
    },
  };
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

const buildContext = (): ChatTurnContext =>
  ({
    session: { user: { id: "user-1" } },
    userId: "user-1",
    chatId: "chat-1",
    streamId: "stream-1",
    turnId: "turn-1",
    model: "gpt-6.1-terra",
    thinkingSetting: undefined,
    message: {
      id: "message-1",
      role: "user",
      parts: [{ type: "text", text: "What is the answer?" }],
    } as ChatMessage,
    uiMessages: [
      {
        id: "message-1",
        role: "user",
        parts: [{ type: "text", text: "What is the answer?" }],
      },
    ] as ChatMessage[],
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
  }) as unknown as ChatTurnContext;

type RecordedWrite = { type: string; data?: AppUsage };

const buildWriter = () => {
  const writes: RecordedWrite[] = [];
  const writer = {
    write: (part: RecordedWrite) => {
      writes.push(part);
    },
    merge: vi.fn(),
  } as unknown as StreamWriter;
  return { writer, writes };
};

const runTurn = async (
  gatewayCosts?: readonly [string, string],
  uiMessages?: ChatMessage[]
) => {
  modelHolder.current = buildTwoStepModel({ gatewayCosts });
  const ctx = buildContext();
  if (uiMessages) {
    Object.assign(ctx, { uiMessages });
  }
  const { writer, writes } = buildWriter();
  await runTextChat(ctx, writer);
  await ctx.turnSettlement.promise;
  const usagePart = writes.find((part) => part.type === "data-usage");
  return { ctx, usagePart };
};

describe("a two-step text turn is charged", () => {
  beforeEach(() => {
    chargeUsageSafeMock.mockReset();
    chargeUsageSafeMock.mockResolvedValue(undefined);
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
  });

  it("with the attached presentation handed to the deck tool", async () => {
    await runTurn(undefined, [
      {
        id: "u1",
        role: "user",
        parts: [
          {
            type: "file",
            mediaType: PPTX_MIME_TYPE,
            url: "https://blob.example/brand.pptx",
            filename: "brand.pptx",
          } as ChatMessage["parts"][number],
        ],
      },
    ]);

    expect(generatePptxMock).toHaveBeenCalledWith(
      expect.objectContaining({
        template: {
          url: "https://blob.example/brand.pptx",
          name: "brand.pptx",
        },
      })
    );
  });

  it("the sum of the gateway costs of both steps, once", async () => {
    // Arrange
    const gatewayCosts = ["0.0125", "0.0375"] as const;

    // Act
    const { ctx, usagePart } = await runTurn(gatewayCosts);

    // Assert: 0.0125 + 0.0375
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    const [chargeArgs] = chargeUsageSafeMock.mock.calls[0] as [
      { usdCost: number; modelId: string; userId: string },
    ];
    expect(chargeArgs.usdCost).toBeCloseTo(0.05, 12);
    expect(chargeArgs.modelId).toBe(TOKENLENS_TEST_MODEL_ID);
    expect(chargeArgs.userId).toBe("user-1");
    expect(ctx.lastUsage.value?.costUSD?.totalUSD).toBeCloseTo(0.05, 12);
    expect(usagePart?.data?.costUSD?.totalUSD).toBeCloseTo(0.05, 12);
  });

  it("with the cache token sums of both steps passed along", async () => {
    // Arrange
    const sumOf = (field: "total" | "cacheRead" | "cacheWrite" | "noCache") =>
      (STEP_ONE_USAGE.inputTokens[field] ?? 0) +
      (STEP_TWO_USAGE.inputTokens[field] ?? 0);

    // Act
    await runTurn(["0.0125", "0.0375"]);

    // Assert
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenUsage: {
          inputTokens: sumOf("total"),
          cacheReadTokens: sumOf("cacheRead"),
          cacheWriteTokens: sumOf("cacheWrite"),
          noCacheTokens: sumOf("noCache"),
        },
      })
    );
  });

  it("with the per-step breakdown in the [chat-cache] line", async () => {
    // Arrange
    const infoSpy = vi.spyOn(console, "info");

    // Act
    await runTurn(["0.0125", "0.0375"]);

    // Assert
    const logged = infoSpy.mock.calls.find(
      ([tag]) => tag === "[chat-cache]"
    )?.[1];
    expect(logged).toMatchObject({
      steps: 2,
      stepInputTokens: `${STEP_ONE_USAGE.inputTokens.total},${STEP_TWO_USAGE.inputTokens.total}`,
      stepToolCalls: "1,0",
      toolNames: "calculator",
    });
  });

  it("with the memory fact counts in the [chat-cache] line", async () => {
    // Arrange
    const infoSpy = vi.spyOn(console, "info");
    infoSpy.mockClear();
    modelHolder.current = buildTwoStepModel({});
    const ctx = buildContext();
    ctx.memory = {
      account: { records: '{"kind":"fact","text":"SECRET"}', count: 1 },
      project: { records: "", count: 0 },
      isRememberingOff: false,
      isSnapshotReused: true,
    };

    // Act
    await runTextChat(ctx, buildWriter().writer);
    await ctx.turnSettlement.promise;

    // Assert
    const logged = infoSpy.mock.calls.find(
      ([tag]) => tag === "[chat-cache]"
    )?.[1];
    expect(logged).toMatchObject({
      accountFactCount: 1,
      projectFactCount: 0,
      isMemorySnapshotReused: true,
    });
    expect(JSON.stringify(logged)).not.toContain("SECRET");
  });

  it.each([
    ["off for a turn with facts", 1, false],
    ["as before for a turn without facts", 0, undefined],
  ])("with telemetry records %s", async (_name, count, isRecorded) => {
    // Arrange
    streamTextSpy.mockClear();
    modelHolder.current = buildTwoStepModel({});
    const ctx = buildContext();
    ctx.memory = {
      account: { records: "", count },
      project: { records: "", count: 0 },
      isRememberingOff: false,
      isSnapshotReused: false,
    };

    // Act
    await runTextChat(ctx, buildWriter().writer);
    await ctx.turnSettlement.promise;

    // Assert
    const { telemetry } = streamTextSpy.mock.calls[0][0];
    expect(telemetry.recordInputs).toBe(isRecorded);
    expect(telemetry.recordOutputs).toBe(isRecorded);
  });

  it("with telemetry records off for a turn with the search of past chats", async () => {
    // Arrange
    streamTextSpy.mockClear();
    modelHolder.current = buildTwoStepModel({});
    const ctx = buildContext();
    ctx.chatSearch = { isEnabledBySetting: false, projectId: null };

    // Act
    await runTextChat(ctx, buildWriter().writer);
    await ctx.turnSettlement.promise;

    // Assert
    const { telemetry } = streamTextSpy.mock.calls[0][0];
    expect(telemetry.recordInputs).toBe(false);
    expect(telemetry.recordOutputs).toBe(false);
  });

  it("the same amount, without token sums, when the cache summary throws", async () => {
    // Arrange
    summarizeCacheUsageOverride.current = () => {
      throw new Error("summary broke");
    };

    try {
      // Act
      await runTurn(["0.0125", "0.0375"]);
    } finally {
      summarizeCacheUsageOverride.current = undefined;
    }

    // Assert
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    const [chargeArgs] = chargeUsageSafeMock.mock.calls[0] as [
      { usdCost: number; tokenUsage?: unknown },
    ];
    expect(chargeArgs.usdCost).toBeCloseTo(0.05, 12);
    expect(chargeArgs.tokenUsage).toBeUndefined();
  });

  it("with the usage of the last step in the record it leaves", async () => {
    // Arrange
    const gatewayCosts = ["0.0125", "0.0375"] as const;

    // Act
    const { ctx, usagePart } = await runTurn(gatewayCosts);

    // Assert: step 2 numbers, not the sum of both steps
    const expectedUsage = {
      inputTokens: STEP_TWO_USAGE.inputTokens.total,
      outputTokens: STEP_TWO_USAGE.outputTokens.total,
      totalTokens: 2500,
      inputTokenDetails: {
        noCacheTokens: STEP_TWO_USAGE.inputTokens.noCache,
        cacheReadTokens: STEP_TWO_USAGE.inputTokens.cacheRead,
        cacheWriteTokens: STEP_TWO_USAGE.inputTokens.cacheWrite,
      },
      outputTokenDetails: {
        textTokens: STEP_TWO_USAGE.outputTokens.text,
        reasoningTokens: STEP_TWO_USAGE.outputTokens.reasoning,
      },
      cachedInputTokens: 800,
      reasoningTokens: 150,
    };
    expect(ctx.lastUsage.value).toMatchObject(expectedUsage);
    expect(usagePart?.data).toMatchObject(expectedUsage);
    expect(STEP_ONE_USAGE.inputTokens.total).not.toBe(
      ctx.lastUsage.value?.inputTokens
    );
  });

  it("the TokenLens price of the last step when the gateway reports no cost", async () => {
    // Arrange: no gateway cost on either step

    // Act
    const { ctx } = await runTurn();

    // Assert
    // Step 2 tokens at the fixture rates (USD per 1M): input 2000 * 2/1M
    // + output 500 * 8/1M + reasoning 150 * 12/1M + cache read 800 * 0.5/1M
    // = 0.004 + 0.004 + 0.0018 + 0.0004 = 0.0102.
    // Step 1 is not priced (the sum would be 0.01491).
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    const [chargeArgs] = chargeUsageSafeMock.mock.calls[0] as [
      { usdCost: number },
    ];
    expect(chargeArgs.usdCost).toBeCloseTo(0.0102, 12);
    expect(ctx.lastUsage.value?.costUSD?.totalUSD).toBeCloseTo(0.0102, 12);
  });
});

describe("a two-step text turn on a V4 model is charged the same", () => {
  const runTurnOnV4 = async (gatewayCosts?: readonly [string, string]) => {
    modelHolder.current = buildTwoStepModelV4({ gatewayCosts });
    const ctx = buildContext();
    const { writer, writes } = buildWriter();
    await runTextChat(ctx, writer);
    await ctx.turnSettlement.promise;
    const usagePart = writes.find((part) => part.type === "data-usage");
    return { ctx, usagePart };
  };

  beforeEach(() => {
    chargeUsageSafeMock.mockReset();
    chargeUsageSafeMock.mockResolvedValue(undefined);
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
  });

  it("the sum of the gateway costs of both steps, once", async () => {
    // Arrange
    const gatewayCosts = ["0.0125", "0.0375"] as const;

    // Act
    const { ctx, usagePart } = await runTurnOnV4(gatewayCosts);

    // Assert
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    const [chargeArgs] = chargeUsageSafeMock.mock.calls[0] as [
      { usdCost: number },
    ];
    expect(chargeArgs.usdCost).toBeCloseTo(0.05, 12);
    expect(ctx.lastUsage.value?.costUSD?.totalUSD).toBeCloseTo(0.05, 12);
    expect(usagePart?.data?.costUSD?.totalUSD).toBeCloseTo(0.05, 12);
  });

  it("with the usage of the last step in the record it leaves", async () => {
    // Arrange
    const gatewayCosts = ["0.0125", "0.0375"] as const;

    // Act
    const { ctx, usagePart } = await runTurnOnV4(gatewayCosts);

    // Assert
    const expectedUsage = {
      inputTokens: 2000,
      outputTokens: 500,
      totalTokens: 2500,
      cachedInputTokens: 800,
      reasoningTokens: 150,
    };
    expect(ctx.lastUsage.value).toMatchObject(expectedUsage);
    expect(usagePart?.data).toMatchObject(expectedUsage);
  });

  it("the TokenLens price of the last step when the gateway reports no cost", async () => {
    // Arrange: no gateway cost on either step

    // Act
    const { ctx } = await runTurnOnV4();

    // Assert
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    const [chargeArgs] = chargeUsageSafeMock.mock.calls[0] as [
      { usdCost: number },
    ];
    expect(chargeArgs.usdCost).toBeCloseTo(0.0102, 12);
    expect(ctx.lastUsage.value?.costUSD?.totalUSD).toBeCloseTo(0.0102, 12);
  });
});

describe("a text turn whose stream failed after a finished step", () => {
  const runFailedTurn = async (
    model: MockLanguageModelV3 | MockLanguageModelV4
  ): Promise<ChatTurnContext> => {
    modelHolder.current = model;
    const ctx = buildContext();
    const { writer } = buildWriter();
    await runTextChat(ctx, writer);
    await ctx.turnSettlement.promise;
    return ctx;
  };

  beforeEach(() => {
    chargeUsageSafeMock.mockReset();
    chargeUsageSafeMock.mockResolvedValue(undefined);
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });

  /** The one charge the turn made: its description and USD cost. */
  const readSingleCharge = (): { usdCost: number; description: string } => {
    const [chargeArgs] = chargeUsageSafeMock.mock.calls[0] as [
      { usdCost: number; description: string },
    ];
    return chargeArgs;
  };

  it("step 2 request rejected: errored, charged once normally", async () => {
    // Act
    const ctx = await runFailedTurn(buildStepTwoRequestFailsModel());

    // Assert
    expect(ctx.turnOutcome).toBe("errored");
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(readSingleCharge().description).toBe("Chat completion");
    expect(readSingleCharge().usdCost).toBeCloseTo(0.0125, 12);
  });

  it("step 2 error part then error finish: errored, charged once normally", async () => {
    // Act
    const ctx = await runFailedTurn(buildStepTwoErrorPartModel());

    // Assert
    expect(ctx.turnOutcome).toBe("errored");
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(readSingleCharge().description).toBe("Chat completion");
    expect(readSingleCharge().usdCost).toBeCloseTo(0.0125, 12);
  });
});
