import { generateText, NoObjectGeneratedError } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { myProvider } from "@/lib/ai/providers";
import { extractMemory } from "@/server/modules/memory/extract-memory";
import { MemoryExtractionError } from "@/server/modules/memory/extraction-error";
import type { TranscriptLine } from "@/server/modules/memory/select-transcript";

vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: vi.fn(),
}));
vi.mock("@/lib/ai/providers", () => ({
  myProvider: { languageModel: vi.fn(() => "model") },
}));

const lines: TranscriptLine[] = [
  {
    ref: "m1",
    messageId: "message-1",
    role: "user",
    isContext: false,
    text: "Сдаём черновик до 20 января",
    fileNames: [],
    createdAt: new Date("2026-12-20T09:00:00Z"),
  },
];

const answer = (gateway: Record<string, unknown> | undefined): void => {
  vi.mocked(generateText).mockResolvedValue({
    output: {
      operations: [
        {
          op: "add",
          text: "Сдать черновик до 20 января 2027",
          kind: "goal",
          evidence: { messageRef: "m1", quote: "до 20 января" },
        },
        {
          op: "add",
          text: "Выдумка",
          kind: "fact",
          evidence: { messageRef: "m1", quote: "этого не было" },
        },
      ],
    },
    usage: { inputTokens: 900, outputTokens: 80 },
    providerMetadata: gateway && { gateway },
  } as unknown as Awaited<ReturnType<typeof generateText>>);
};

const extract = (): ReturnType<typeof extractMemory> =>
  extractMemory({
    scope: "project",
    projectName: "Диплом",
    projectInstructions: null,
    facts: [],
    lines,
  });

const callOptions = (): Record<string, unknown> =>
  vi.mocked(generateText).mock.calls[0]?.[0] as Record<string, unknown>;

describe("extractMemory", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the checked operations and the usage", async () => {
    // Arrange
    answer({ cost: "0.0011" });

    // Act
    const result = await extract();

    // Assert
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected.map(({ reason }) => reason)).toEqual([
      "quote_not_found",
    ]);
    expect(result.usage).toEqual({ inputTokens: 900, outputTokens: 80 });
    expect(result.costUsd).toBe(0.0011);
    expect(myProvider.languageModel).toHaveBeenCalledWith("memory-model");
  });

  it("throws without the model's text when its output is invalid", async () => {
    // Arrange
    const secretText = "Научрук Ирина, диагноз";
    vi.mocked(generateText).mockRejectedValue(
      new NoObjectGeneratedError({
        message: "No object generated.",
        cause: new Error(secretText),
        text: secretText,
        response: { id: "r", modelId: "m", timestamp: new Date() },
        usage: {
          inputTokens: 10,
          outputTokens: 5,
        } as NoObjectGeneratedError["usage"] & object,
        finishReason: "stop",
      })
    );

    // Act
    const error: unknown = await extract().catch((caught) => caught);

    // Assert
    expect(error).toBeInstanceOf(MemoryExtractionError);
    expect(error).toMatchObject({
      finishReason: "stop",
      usage: { inputTokens: 10, outputTokens: 5 },
    });
    const everything = Object.getOwnPropertyNames(error).map((key) =>
      JSON.stringify((error as Record<string, unknown>)[key])
    );
    expect(everything.join()).not.toContain("Ирина");
    expect((error as Error).cause).toBeUndefined();
  });

  it("caps the length of the answer", async () => {
    answer(undefined);

    await extract();

    expect(callOptions()).toMatchObject({ maxOutputTokens: 4000 });
  });

  it("asks only hosts that do not train on prompts", async () => {
    // Arrange
    answer(undefined);

    // Act
    await extract();

    // Assert
    expect(callOptions()).toMatchObject({
      providerOptions: { gateway: { disallowPromptTraining: true } },
    });
  });

  it("records nothing in telemetry", async () => {
    // Arrange
    answer(undefined);

    // Act
    await extract();

    // Assert
    expect(callOptions()).toMatchObject({
      telemetry: { recordInputs: false, recordOutputs: false },
    });
  });

  it("reports no cost when the gateway gave none", async () => {
    // Arrange
    answer(undefined);

    // Act
    const result = await extract();

    // Assert
    expect(result.costUsd).toBeNull();
  });

  it("bills the market cost of a generation with our own key", async () => {
    // Arrange
    answer({ cost: "0", marketCost: "0.002" });

    // Act
    const result = await extract();

    // Assert
    expect(result.costUsd).toBe(0.002);
  });
});
