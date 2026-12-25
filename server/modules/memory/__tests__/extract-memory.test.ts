import { generateText } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { myProvider } from "@/lib/ai/providers";
import { extractMemory } from "@/server/modules/memory/extract-memory";
import type { TranscriptLine } from "@/server/modules/memory/select-transcript";

vi.mock("ai", () => ({
  generateText: vi.fn(),
  Output: { object: vi.fn(() => "object-output") },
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

const extract = (
  fallbackModelIds?: string[]
): ReturnType<typeof extractMemory> =>
  extractMemory({
    projectName: "Диплом",
    projectInstructions: null,
    facts: [],
    lines,
    fallbackModelIds,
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

  it("records nothing in telemetry and names fallback models", async () => {
    // Arrange
    answer(undefined);

    // Act
    await extract();

    // Assert
    expect(callOptions()).toMatchObject({
      telemetry: { recordInputs: false, recordOutputs: false },
      providerOptions: {
        gateway: { models: expect.arrayContaining([expect.any(String)]) },
      },
    });
  });

  it("sends no fallback when there is none", async () => {
    // Arrange
    answer(undefined);

    // Act
    const result = await extract([]);

    // Assert
    expect(callOptions().providerOptions).toBeUndefined();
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
