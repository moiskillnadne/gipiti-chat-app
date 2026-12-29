import { asSchema, type Tool } from "ai";
import { describe, expect, it, vi } from "vitest";

import { buildChatTools } from "@/app/(chat)/api/chat/_lib/chat-tools";
import { createImageUsageAccumulator } from "@/lib/ai/tools/generate-image";
import {
  extractUrlWithTavily,
  searchWithTavily,
} from "@/lib/search/tavily-client";

// Every module behind `buildChatTools` that opens a database or a provider.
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
vi.mock("@/lib/ai/tools/generate-pptx", () => ({ generatePptx: () => ({}) }));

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
        webSearchEnabled: true,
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

describe("the tool set and the search toggle", () => {
  const describeTools = async (webSearchEnabled: boolean) => {
    const tools =
      buildChatTools(
        {
          model: "sonnet-5.6",
          session: { user: { id: "user-1" } } as never,
          chatId: "chat-1",
          userId: "user-1",
          imageUsageAccumulator: createImageUsageAccumulator(),
          webSearchEnabled,
        },
        undefined
      ) ?? {};
    const search = tools.webSearch as Tool;

    return {
      names: Object.keys(tools),
      description: search.description,
      inputSchema: await asSchema(search.inputSchema).jsonSchema,
    };
  };

  it("is the same with search on and off", async () => {
    // Act
    const withSearch = await describeTools(true);
    const withoutSearch = await describeTools(false);

    // Assert
    expect(withSearch.names).toContain("webSearch");
    expect(withoutSearch).toEqual(withSearch);
  });

  it("passes the toggle to webSearch", async () => {
    // Arrange
    const tools = buildChatTools(
      {
        model: "sonnet-5.6",
        session: { user: { id: "user-1" } } as never,
        chatId: "chat-1",
        userId: "user-1",
        imageUsageAccumulator: createImageUsageAccumulator(),
        webSearchEnabled: false,
      },
      undefined
    );
    const execute = tools?.webSearch.execute as unknown as LookupExecute;

    // Act
    const output = await execute(
      { query: "weather" },
      { toolCallId: "call-1", messages: [] }
    );

    // Assert
    expect(output.refusalReason).toBe("disabled");
    expect(searchWithTavily).not.toHaveBeenCalled();
  });
});
