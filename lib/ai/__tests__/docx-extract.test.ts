import { Document, Packer, Paragraph } from "docx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/types";
import { zipOf } from "@/server/modules/document-parser/__tests__/zip-of";
import { attachDocxContentForModel } from "../docx-extract";
import { DOCX_MIME_TYPE } from "../docx-mime-type";
import { resetDocxTextCache } from "../docx-text-cache";

vi.mock("server-only", () => ({}));

const docxMessage = (url: string): ChatMessage => ({
  id: "m1",
  role: "user",
  parts: [
    { type: "file", mediaType: DOCX_MIME_TYPE, filename: "report.docx", url },
    { type: "text", text: "Summarize" },
  ],
});

const BLOB_ORIGIN = "https://store.public.blob.vercel-storage.com";
const UNREADABLE_PART = {
  type: "text",
  text: '[Не удалось прочитать файл "report.docx".]',
};

const readableDocx = (): Promise<Buffer> =>
  Packer.toBuffer(
    new Document({ sections: [{ children: [new Paragraph("Готово")] }] })
  );

/** A zip with more parts than any document has. */
const refusedDocx = (): Uint8Array =>
  zipOf(Array.from({ length: 2001 }, (_, index) => [`word/${index}.xml`, "x"]));

const stubFetch = (bytes: Uint8Array) => {
  const fetchSpy = vi.fn(async () => new Response(new Uint8Array(bytes)));
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
};

describe("attachDocxContentForModel", () => {
  beforeEach(() => {
    resetDocxTextCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("never fetches a URL outside the Blob store and degrades to an error note", async () => {
    // Arrange
    const fetchSpy = vi.fn(
      async () => new Response("internal secret", { status: 200 })
    );
    vi.stubGlobal("fetch", fetchSpy);
    vi.spyOn(console, "error").mockReturnValue(undefined);

    // Act
    const [result] = await attachDocxContentForModel([
      docxMessage("http://10.0.0.5/internal/report.docx"),
    ]);

    // Assert
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.parts[0]).toEqual({
      type: "text",
      text: '[Не удалось прочитать файл "report.docx".]',
    });
    expect(result.parts[1]).toEqual({ type: "text", text: "Summarize" });
  });

  it("downloads a Blob-hosted document through the fetch policy", async () => {
    // Arrange: not a real .docx, so extraction fails after the download.
    const fetchSpy = vi.fn(
      async () => new Response("not a docx", { status: 200 })
    );
    vi.stubGlobal("fetch", fetchSpy);
    vi.spyOn(console, "error").mockReturnValue(undefined);
    const blobUrl = "https://store.public.blob.vercel-storage.com/report.docx";

    // Act
    await attachDocxContentForModel([docxMessage(blobUrl)]);

    // Assert
    expect(fetchSpy).toHaveBeenCalledWith(
      blobUrl,
      expect.objectContaining({ redirect: "error" })
    );
  });

  it("tells the model an empty document is empty without logging an error", async () => {
    // Arrange: a 0-byte blob, as the upload stored before GIPITI-264.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array(0), { status: 200 }))
    );
    const errorSpy = vi.spyOn(console, "error").mockReturnValue(undefined);
    const warnSpy = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const blobUrl = "https://store.public.blob.vercel-storage.com/report.docx";

    // Act
    const [result] = await attachDocxContentForModel([docxMessage(blobUrl)]);

    // Assert
    expect(result.parts[0]).toEqual({
      type: "text",
      text: '[Файл "report.docx" пустой: в нём нет данных.]',
    });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "Skipping empty DOCX attachment",
      blobUrl
    );
  });

  it("turns a refused document into the note and still reads the next one", async () => {
    // Arrange
    const good = await readableDocx();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) =>
        String(url).endsWith("bad.docx")
          ? new Response(new Uint8Array(refusedDocx()))
          : new Response(new Uint8Array(good))
      )
    );
    const errorSpy = vi.spyOn(console, "error").mockReturnValue(undefined);

    // Act
    const [bad, next] = await attachDocxContentForModel([
      docxMessage(`${BLOB_ORIGIN}/bad.docx`),
      docxMessage(`${BLOB_ORIGIN}/good.docx`),
    ]);

    // Assert
    expect(bad.parts[0]).toEqual(UNREADABLE_PART);
    expect(next.parts[0]).toEqual({
      type: "text",
      text: 'Содержимое документа "report.docx":\n\n<p>Готово</p>',
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "Failed to extract DOCX",
      `${BLOB_ORIGIN}/bad.docx`,
      "ZipRefusedError"
    );
  });

  it("remembers a text by URL and keeps each part's own name", async () => {
    // Arrange
    const fetchSpy = stubFetch(await readableDocx());
    const message = docxMessage(`${BLOB_ORIGIN}/report.docx`);
    const renamed: ChatMessage = {
      ...message,
      parts: [
        {
          type: "file",
          mediaType: DOCX_MIME_TYPE,
          filename: "copy.docx",
          url: `${BLOB_ORIGIN}/report.docx`,
        },
      ],
    };

    // Act: twice in one call, then once more.
    await attachDocxContentForModel([message, message]);
    const [result] = await attachDocxContentForModel([renamed]);

    // Assert
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.parts[0]).toEqual({
      type: "text",
      text: 'Содержимое документа "copy.docx":\n\n<p>Готово</p>',
    });
  });

  it("remembers a refused document and does not log it again", async () => {
    // Arrange
    const fetchSpy = stubFetch(refusedDocx());
    const errorSpy = vi.spyOn(console, "error").mockReturnValue(undefined);
    const message = docxMessage(`${BLOB_ORIGIN}/report.docx`);

    // Act
    await attachDocxContentForModel([message]);
    const [result] = await attachDocxContentForModel([message]);

    // Assert
    expect(result.parts[0]).toEqual(UNREADABLE_PART);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("logs nothing for a stopped turn and reads the document next time", async () => {
    // Arrange
    stubFetch(await readableDocx());
    const errorSpy = vi.spyOn(console, "error").mockReturnValue(undefined);
    const message = docxMessage(`${BLOB_ORIGIN}/report.docx`);

    // Act
    const [stopped] = await attachDocxContentForModel([message], {
      abortSignal: AbortSignal.abort(),
    });
    const [next] = await attachDocxContentForModel([message]);

    // Assert
    expect(stopped.parts[0]).toEqual(UNREADABLE_PART);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(next.parts[0]).toMatchObject({
      text: expect.stringContaining("Готово"),
    });
  });

  it("does not remember a failed download", async () => {
    // Arrange
    const fetchSpy = stubFetch(await readableDocx());
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.spyOn(console, "error").mockReturnValue(undefined);
    const message = docxMessage(`${BLOB_ORIGIN}/report.docx`);

    // Act
    const [failed] = await attachDocxContentForModel([message]);
    const [next] = await attachDocxContentForModel([message]);

    // Assert
    expect(failed.parts[0]).toEqual(UNREADABLE_PART);
    expect(next.parts[0]).toMatchObject({
      text: expect.stringContaining("Готово"),
    });
  });
});
