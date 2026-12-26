import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock is hoisted above imports, so the mocks it references must be too.
const { putMock, saveDocumentMock } = vi.hoisted(() => ({
  putMock: vi.fn(),
  saveDocumentMock: vi.fn(),
}));

// The real builder: only the upload and the database are stubbed.
vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ put: putMock }));
vi.mock("@/lib/ai/watermark", () => ({ applyImageWatermark: vi.fn() }));
vi.mock("@/lib/db/query/document/save-document", () => ({
  saveDocument: saveDocumentMock,
}));

import { deckSchema } from "@/lib/ai/pptx/deck-schema";
import { generatePptxTool } from "../generate-pptx";

type ToolExecute = (
  input: unknown,
  options: { toolCallId: string; messages: [] }
) => Promise<{ pptxUrl: string | undefined; content: string }>;

describe("generatePptxTool with the real builder", () => {
  beforeEach(() => {
    putMock.mockReset();
    saveDocumentMock.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {
      // Silence the expected "URL refused" log of the image loader.
    });
  });

  it("uploads a .pptx built from loosely typed input", async () => {
    putMock.mockResolvedValue({ url: "https://blob.example/deck.pptx" });
    const input = deckSchema.parse({
      title: "План",
      theme: null,
      slides: [
        { layout: "title", title: "План", subtitle: null },
        {
          layout: "chart",
          title: "Рост",
          chartType: "bar",
          chartLabels: [2025, 2026],
          chartSeries: [{ name: "Выручка", values: ["1", "2"] }],
        },
        { layout: "image", title: "Фото", imageUrl: "ftp://example.com/a.png" },
      ],
    });
    const tool = generatePptxTool({ userId: "user-1", chatId: "chat-1" });

    const result = await (tool.execute as unknown as ToolExecute)(input, {
      toolCallId: "call-1",
      messages: [],
    });

    expect(result.pptxUrl).toBe("https://blob.example/deck.pptx");
    expect(result.content).toContain("slide(s) 3");
    const [, buffer] = putMock.mock.calls[0];
    // A .pptx is a zip archive.
    expect((buffer as Buffer).subarray(0, 2).toString()).toBe("PK");
  });
});
