import { customProvider } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";

import { buildChatTools } from "@/app/(chat)/api/chat/_lib/chat-tools";
import { createImageUsageAccumulator } from "@/lib/ai/tools/generate-image";

// Every tool module behind `buildChatTools` that opens a database on import.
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
vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: vi.fn(async () => false),
}));
vi.mock("@/lib/ai/media-upload", () => ({ uploadGeneratedImage: vi.fn() }));
vi.mock("@/lib/db/query/document/save-document", () => ({
  saveDocument: vi.fn(),
}));
vi.mock("@/server/modules/subscription/is-free-user", () => ({
  isFreeUserById: vi.fn(),
}));
vi.mock("@/lib/ai/tools/web-search", () => ({ webSearch: () => ({}) }));
vi.mock("@/lib/ai/tools/extract-url", () => ({ extractUrl: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-pdf", () => ({ generatePdf: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-docx", () => ({ generateDocx: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-markdown", () => ({
  generateMarkdown: () => ({}),
}));
vi.mock("@/lib/ai/tools/generate-txt", () => ({ generateTxt: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-csv", () => ({ generateCsv: () => ({}) }));
vi.mock("@/lib/ai/tools/generate-pptx", () => ({ generatePptx: () => ({}) }));

type ImageExecute = (
  input: { prompt: string; modelId: string },
  options: { toolCallId: string; messages: [] }
) => Promise<{ content: string }>;

describe("the image tool of a chat turn", () => {
  it("asks the turn budget before calling a provider", async () => {
    // Arrange
    const imageModel = new MockLanguageModelV4();
    globalThis.AI_SDK_DEFAULT_PROVIDER = customProvider({
      languageModels: { "google/gemini-nano-banana-3": imageModel },
    });
    const reserveImage = vi.fn(async () => ({
      isAllowed: false as const,
      reason: "balance" as const,
    }));
    const tools = buildChatTools(
      {
        model: "sonnet-5.6",
        session: { user: { id: "user-1" } } as never,
        chatId: "chat-1",
        userId: "user-1",
        imageUsageAccumulator: createImageUsageAccumulator(),
        webSearchEnabled: true,
        turnBudget: { reserveImage } as never,
      },
      undefined
    );
    const execute = tools?.generateImage.execute as unknown as ImageExecute;

    // Act
    const output = await execute(
      { prompt: "a cat", modelId: "model" },
      { toolCallId: "call-1", messages: [] }
    );

    // Assert
    expect(reserveImage).toHaveBeenCalledOnce();
    expect(imageModel.doStreamCalls).toHaveLength(0);
    expect(output.content).toContain("Nothing was charged");
  });
});
