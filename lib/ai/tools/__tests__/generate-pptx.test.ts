import { asSchema } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock is hoisted above imports, so the mocks it references must be too.
const { putMock, saveDocumentMock, createPptxBufferMock } = vi.hoisted(() => ({
  putMock: vi.fn(),
  saveDocumentMock: vi.fn(),
  createPptxBufferMock: vi.fn(),
}));

vi.mock("@vercel/blob", () => ({ put: putMock }));
vi.mock("@/lib/ai/watermark", () => ({ applyImageWatermark: vi.fn() }));
vi.mock("@/lib/db/query/document/save-document", () => ({
  saveDocument: saveDocumentMock,
}));
vi.mock("@/lib/ai/pptx/create-pptx-buffer", () => ({
  createPptxBuffer: createPptxBufferMock,
}));

import type { Deck } from "@/lib/ai/pptx/deck-schema";
import { generatePptxTool } from "../generate-pptx";

/** What it took before styling, and the 1,200 characters styling may add. */
const MAX_TOOL_CHARACTERS = 2362 + 1200;
const PPTX_FILENAME = /^generated-.+\.pptx$/;

type ToolExecute = (
  input: Deck,
  options: { toolCallId: string; messages: [] }
) => Promise<{
  id: string;
  pptxUrl: string | undefined;
  title: string;
  content: string;
  needsFix?: boolean;
}>;

const runTool = (deck: Deck) => {
  const pptxTool = generatePptxTool({ userId: "user-1", chatId: "chat-1" });
  return (pptxTool.execute as unknown as ToolExecute)(deck, {
    toolCallId: "call-1",
    messages: [],
  });
};

const DECK: Deck = {
  title: "План",
  slides: [{ layout: "title", title: "План" }],
};

describe("generatePptxTool", () => {
  beforeEach(() => {
    putMock.mockReset();
    saveDocumentMock.mockReset();
    createPptxBufferMock.mockReset();
    createPptxBufferMock.mockResolvedValue({
      buffer: Buffer.from("pptx"),
      missingImageSlides: [],
      adjustments: [],
    });
    vi.spyOn(console, "error").mockImplementation(() => {
      // Silence the expected "Failed to generate" log in the failure case.
    });
  });

  it("uploads the file and records the document", async () => {
    putMock.mockResolvedValue({ url: "https://blob.example/deck.pptx" });

    const result = await runTool(DECK);

    const [filename, , options] = putMock.mock.calls[0];
    expect(filename).toMatch(PPTX_FILENAME);
    expect(options).toEqual({
      access: "public",
      contentType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });
    expect(saveDocumentMock).toHaveBeenCalledWith({
      id: result.id,
      title: "План",
      content: "https://blob.example/deck.pptx",
      kind: "pptx",
      userId: "user-1",
    });
    expect(result.pptxUrl).toBe("https://blob.example/deck.pptx");
  });

  it("returns an undefined url instead of throwing when the upload fails", async () => {
    putMock.mockRejectedValue(new Error("blob down"));

    const result = await runTool(DECK);

    expect(result.pptxUrl).toBeUndefined();
    expect(result.needsFix).toBeUndefined();
    expect(saveDocumentMock).not.toHaveBeenCalled();
  });

  it("names the slides whose image is missing", async () => {
    putMock.mockResolvedValue({ url: "https://blob.example/deck.pptx" });
    createPptxBufferMock.mockResolvedValue({
      buffer: Buffer.from("pptx"),
      missingImageSlides: [2, 5],
      adjustments: [],
    });

    const result = await runTool(DECK);

    expect(result.content).toContain("slide(s) 2, 5");
  });

  it("passes on what was not done as asked", async () => {
    putMock.mockResolvedValue({ url: "https://blob.example/deck.pptx" });
    createPptxBufferMock.mockResolvedValue({
      buffer: Buffer.from("pptx"),
      missingImageSlides: [],
      adjustments: ["Slide 2: the title is smaller."],
    });

    const result = await runTool(DECK);

    expect(result.content).toContain("tell the user");
    expect(result.content).toContain("Slide 2: the title is smaller.");
  });

  it("says that text was matched to a background the user chose", async () => {
    putMock.mockResolvedValue({ url: "https://blob.example/deck.pptx" });
    const [slide] = DECK.slides;

    const plain = await runTool(DECK);
    const styled = await runTool({
      ...DECK,
      slides: [{ ...slide, backgroundColor: "0B1F44" }],
    });

    expect(plain.content).not.toContain("readable");
    expect(styled.content).toContain("readable");
  });

  it("keeps the description and schema within their budget", async () => {
    const { description = "", inputSchema } = generatePptxTool({
      userId: "user-1",
      chatId: "chat-1",
    });

    const schema = JSON.stringify(await asSchema(inputSchema).jsonSchema);

    expect(description.length + schema.length).toBeLessThanOrEqual(
      MAX_TOOL_CHARACTERS
    );
  });

  it("tells the model what to fix and builds nothing for a bad slide", async () => {
    const result = await runTool({
      title: "D",
      slides: [{ layout: "chart", title: "c", chartType: "bar" }],
    });

    expect(result.pptxUrl).toBeUndefined();
    expect(result.content).toContain("Slide 1:");
    expect(result.needsFix).toBe(true);
    expect(createPptxBufferMock).not.toHaveBeenCalled();
    expect(putMock).not.toHaveBeenCalled();
  });
});
