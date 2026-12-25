import { describe, expect, it, vi } from "vitest";

import { buildChatTools } from "@/app/(chat)/api/chat/_lib/chat-tools";
import { createImageUsageAccumulator } from "@/lib/ai/tools/generate-image";
import {
  extractUrlWithTavily,
  searchWithTavily,
} from "@/lib/search/tavily-client";

// Every module behind `buildChatTools` that opens a database or a provider.
vi.mock("@/lib/search/tavily-client", () => ({
  extractUrlWithTavily: vi.fn(),
  formatExtractedContentForLLM: vi.fn(),
  formatSearchResultsForLLM: vi.fn(),
  searchWithTavily: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({ chargeUsage: vi.fn() }));
vi.mock("@/lib/ai/media-upload", () => ({ uploadGeneratedImage: vi.fn() }));
vi.mock("@/lib/db/query/document/save-document", () => ({
  saveDocument: vi.fn(),
}));
vi.mock("@/server/modules/subscription/is-free-user", () => ({
  isFreeUserById: vi.fn(),
}));
vi.mock("@/lib/ai/tools/generate-pdf", () => ({ generatePdf: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-docx", () => ({ generateDocx: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-markdown", () => ({
  generateMarkdown: () => ({}),
}));
vi.mock("@/lib/ai/tools/generate-txt", () => ({ generateTxt: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-csv", () => ({ generateCsv: () => ({}) }));

type LookupExecute = (
  input: Record<string, unknown>,
  options: { toolCallId: string; messages: [] }
) => Promise<{ refusalReason?: string }>;

describe("the lookup tools of a chat turn", () => {
  it.each([
    ["webSearch", { query: "weather" }],
    ["extractUrl", { urls: ["https://a.example"] }],
  ] as const)("%s asks the turn budget first", async (name, input) => {
    // Arrange
    const reserveSearch = vi.fn(async () => ({ isAllowed: false as const }));
    const tools = buildChatTools(
      {
        model: "sonnet-5.6",
        session: { user: { id: "user-1" } } as never,
        chatId: "chat-1",
        userId: "user-1",
        imageUsageAccumulator: createImageUsageAccumulator(),
        turnBudget: { reserveSearch } as never,
      },
      undefined
    );
    const execute = tools?.[name].execute as unknown as LookupExecute;

    // Act
    const output = await execute(input, {
      toolCallId: "call-1",
      messages: [],
    });

    // Assert
    expect(reserveSearch).toHaveBeenCalledOnce();
    expect(output.refusalReason).toBe("balance");
    expect(searchWithTavily).not.toHaveBeenCalled();
    expect(extractUrlWithTavily).not.toHaveBeenCalled();
  });
});
