import { asSchema } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock is hoisted above imports, so the mocks it references must be too.
const mocks = vi.hoisted(() => ({
  putMock: vi.fn(),
  saveDocumentMock: vi.fn(),
  createPptxBufferMock: vi.fn(),
  createTemplatePptxMock: vi.fn(),
  fetchBytesMock: vi.fn(),
}));
const {
  putMock,
  saveDocumentMock,
  createPptxBufferMock,
  createTemplatePptxMock,
  fetchBytesMock,
} = mocks;

vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ put: mocks.putMock }));
vi.mock("@/lib/ai/watermark", () => ({ applyImageWatermark: vi.fn() }));
vi.mock("@/lib/db/query/document/save-document", () => ({
  saveDocument: mocks.saveDocumentMock,
}));
vi.mock("@/lib/ai/pptx/create-pptx-buffer", () => ({
  createPptxBuffer: mocks.createPptxBufferMock,
}));
vi.mock("@/lib/ai/pptx/create-template-pptx", () => ({
  createTemplatePptx: mocks.createTemplatePptxMock,
}));
vi.mock(
  "@/server/modules/uploads/attachment-fetch-policy",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/server/modules/uploads/attachment-fetch-policy")
    >()),
    fetchAttachmentBytes: mocks.fetchBytesMock,
  })
);

import { type Deck, deckSchema } from "@/lib/ai/pptx/deck-schema";
import { TemplateFitError } from "@/lib/ai/pptx/template-errors";
import { templateFailures } from "@/lib/ai/pptx/template-guard";
import { pptxTextCache } from "@/lib/ai/pptx-extract";
import { DocumentParseError } from "@/server/modules/document-parser/parse-in-worker";
import { generatePptxTool } from "../generate-pptx";

/** What it took before styling, and what styling and templates may add. */
const MAX_TOOL_CHARACTERS = 2362 + 1200 + 300;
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
      isTextReadable: true,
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
      abortSignal: expect.any(AbortSignal),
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
      isTextReadable: true,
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
      isTextReadable: true,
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

const TEMPLATE_URL = "https://store.public.blob.vercel-storage.com/brand.pptx";
const TEMPLATE_DECK: Deck = { ...DECK, useTemplate: true };

const runOnTemplate = (
  deck: Deck,
  {
    templateUrl = TEMPLATE_URL,
    abortSignal = undefined as AbortSignal | undefined,
    userId = "user-1",
    pptxTool = undefined as ReturnType<typeof generatePptxTool> | undefined,
  } = {}
) => {
  const used =
    pptxTool ??
    generatePptxTool({
      userId,
      chatId: "chat-1",
      template: templateUrl
        ? { url: templateUrl, name: "brand.pptx" }
        : undefined,
    });
  return (used.execute as unknown as ToolExecute)(deck, {
    toolCallId: "call-1",
    messages: [],
    ...(abortSignal ? { abortSignal } : {}),
  });
};

describe("generatePptxTool with a template", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    templateFailures.clear();
    putMock.mockResolvedValue({ url: "https://blob.example/deck.pptx" });
    fetchBytesMock.mockResolvedValue(new Uint8Array([1]));
    for (const build of [createPptxBufferMock, createTemplatePptxMock]) {
      build.mockResolvedValue({
        buffer: Buffer.from("pptx"),
        isTextReadable: true,
        missingImageSlides: [],
        adjustments: [],
      });
    }
    vi.spyOn(console, "warn").mockImplementation(() => {
      // The refusals log a warning.
    });
  });

  it("builds on the attached file when asked to", async () => {
    const result = await runOnTemplate(TEMPLATE_DECK);

    expect(result.pptxUrl).toBeDefined();
    expect(fetchBytesMock).toHaveBeenCalledWith(
      TEMPLATE_URL,
      expect.objectContaining({ maxBytes: 10 * 1024 * 1024 })
    );
    expect(createTemplatePptxMock).toHaveBeenCalled();
    expect(createPptxBufferMock).not.toHaveBeenCalled();
  });

  it("changes nothing when the model does not ask for the template", async () => {
    await runOnTemplate(DECK);

    expect(fetchBytesMock).not.toHaveBeenCalled();
    expect(createPptxBufferMock).toHaveBeenCalled();
  });

  it("builds no ordinary deck when nothing is attached", async () => {
    const result = await runOnTemplate(TEMPLATE_DECK, { templateUrl: "" });

    expect(result).toMatchObject({ pptxUrl: undefined, needsFix: true });
    expect(result.content).toContain("no .pptx or .potx file attached");
    expect(result.content).toContain("Tell the user");
    expect(createPptxBufferMock).not.toHaveBeenCalled();
    expect(putMock).not.toHaveBeenCalled();
  });

  it.each([
    [new DocumentParseError("PresentationRefusedError"), "cannot be used"],
    [new DocumentParseError("worker"), "could not be read right now"],
    [new TemplateFitError(), "takes too many slides"],
  ])("says why %s stopped it", async (error, reason) => {
    createTemplatePptxMock.mockRejectedValue(error);

    const result = await runOnTemplate(TEMPLATE_DECK);

    expect(result.content).toContain(reason);
    expect(result.pptxUrl).toBeUndefined();
    expect(createPptxBufferMock).not.toHaveBeenCalled();
  });

  it("hands the turn's stop on and reports nothing", async () => {
    const controller = new AbortController();
    createTemplatePptxMock.mockImplementation(() => {
      controller.abort();
      return Promise.reject(new DocumentParseError("aborted"));
    });

    await expect(
      runOnTemplate(TEMPLATE_DECK, { abortSignal: controller.signal })
    ).rejects.toThrow();
    expect(createTemplatePptxMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("names the file the deck was built on", async () => {
    const result = await runOnTemplate(TEMPLATE_DECK);

    expect(result.content).toContain('attached file "brand.pptx"');
  });

  it.each([
    [true, true],
    [false, false],
  ])(
    "claims readable text only when it is (%s)",
    async (isTextReadable, isSaid) => {
      createTemplatePptxMock.mockResolvedValue({
        buffer: Buffer.from("pptx"),
        isTextReadable,
        missingImageSlides: [],
        adjustments: [],
      });

      const result = await runOnTemplate({
        ...TEMPLATE_DECK,
        backgroundColor: "000000",
      });

      expect(result.content.includes("All text is readable")).toBe(isSaid);
    }
  );

  it("does not try a file that failed by its own fault again", async () => {
    createTemplatePptxMock.mockRejectedValue(
      new DocumentParseError("PresentationRefusedError")
    );
    await runOnTemplate(TEMPLATE_DECK);

    const result = await runOnTemplate(TEMPLATE_DECK);

    expect(result.content).toContain("cannot be used");
    expect(createTemplatePptxMock).toHaveBeenCalledTimes(1);
    expect(fetchBytesMock).toHaveBeenCalledTimes(1);
  });

  it("tries again after a failure that was not the file's", async () => {
    createTemplatePptxMock.mockRejectedValue(new DocumentParseError("memory"));
    await runOnTemplate(TEMPLATE_DECK);

    await runOnTemplate(TEMPLATE_DECK);

    expect(createTemplatePptxMock).toHaveBeenCalledTimes(2);
  });

  it("does not try a file its text reader could not read", async () => {
    pptxTextCache.rememberUnreadable(TEMPLATE_URL);

    const result = await runOnTemplate(TEMPLATE_DECK);
    pptxTextCache.clear();

    expect(result.content).toContain("cannot be used");
    expect(fetchBytesMock).not.toHaveBeenCalled();
  });

  it("builds one template deck of a user at a time", async () => {
    let running = 0;
    let most = 0;
    createTemplatePptxMock.mockImplementation(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 10));
      running -= 1;
      return {
        buffer: Buffer.from("pptx"),
        missingImageSlides: [],
        adjustments: [],
      };
    });

    await Promise.all([
      runOnTemplate(TEMPLATE_DECK),
      runOnTemplate(TEMPLATE_DECK),
      runOnTemplate(TEMPLATE_DECK),
    ]);

    expect(createTemplatePptxMock).toHaveBeenCalledTimes(3);
    expect(most).toBe(1);
  });

  it("gives all the template work of a turn one time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const pptxTool = generatePptxTool({
      userId: "user-1",
      chatId: "chat-1",
      template: { url: TEMPLATE_URL, name: "brand.pptx" },
    });
    createTemplatePptxMock.mockImplementation(() => {
      vi.setSystemTime(Date.now() + 31_000);
      return Promise.resolve({
        buffer: Buffer.from("pptx"),
        missingImageSlides: [],
        adjustments: [],
      });
    });
    await runOnTemplate(TEMPLATE_DECK, { pptxTool });

    const result = await runOnTemplate(TEMPLATE_DECK, { pptxTool });
    vi.useRealTimers();

    expect(result.content).toContain("took too long");
    expect(createTemplatePptxMock).toHaveBeenCalledTimes(1);
  });

  it("reads useTemplate written as text", () => {
    const deck = deckSchema.parse({ ...DECK, useTemplate: "True" });

    expect(deck.useTemplate).toBe(true);
  });
});
