// Real parsers on small files made here: a Russian PDF and a Word document.

import { Document, Packer, Paragraph } from "docx";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DOCX_MIME_TYPE } from "@/lib/ai/docx-mime-type";
import { getConfiguredPdfmake } from "@/lib/ai/pdf-fonts";
import { extractFileText as extract } from "@/server/modules/projects/file-text/extract-file-text";

const extractFileText = (input: { bytes: Uint8Array; mimeType: string }) =>
  extract({ ...input, signal: AbortSignal.timeout(20_000) });

const RUSSIAN = "Отчёт об опросе: ёжик, Йод, щука — «да».";

const pdfOf = async (content: object[]): Promise<Uint8Array> =>
  await getConfiguredPdfmake()
    .createPdf({ content } as never)
    .getBuffer();

const docxOf = async (paragraphs: string[]): Promise<Uint8Array> =>
  await Packer.toBuffer(
    new Document({
      sections: [{ children: paragraphs.map((text) => new Paragraph(text)) }],
    })
  );

describe("extractFileText", () => {
  it("reads the Cyrillic text layer of a PDF, page by page", async () => {
    const bytes = await pdfOf([
      { text: RUSSIAN },
      { text: "Вторая страница", pageBreak: "before" },
    ]);

    await expect(
      extractFileText({ bytes, mimeType: "application/pdf" })
    ).resolves.toEqual({
      status: "ready",
      text: `${RUSSIAN}\n\nВторая страница`,
      isTruncated: false,
    });
  });

  it("says a PDF without text has none", async () => {
    const bytes = await pdfOf([
      { canvas: [{ type: "rect", x: 0, y: 0, w: 50, h: 50 }] },
    ]);

    await expect(
      extractFileText({ bytes, mimeType: "application/pdf" })
    ).resolves.toEqual({ status: "no_text" });
  });

  it("reads a Word document as plain text", async () => {
    const bytes = await docxOf([RUSSIAN, "Конец"]);

    const outcome = await extractFileText({ bytes, mimeType: DOCX_MIME_TYPE });

    expect(outcome).toMatchObject({ status: "ready", isTruncated: false });
    expect(outcome).toHaveProperty(
      "text",
      expect.stringContaining(`${RUSSIAN}\n\nКонец`)
    );
  });

  it("reads a Windows-1251 CSV without NUL characters", async () => {
    // "да;1" in Windows-1251, then a NUL.
    const bytes = new Uint8Array([0xe4, 0xe0, 0x3b, 0x31, 0x00]);

    await expect(
      extractFileText({ bytes, mimeType: "text/csv" })
    ).resolves.toMatchObject({ text: "да;1" });
  });

  it("cuts a long text at 300 000 characters", async () => {
    const bytes = new TextEncoder().encode("я".repeat(300_001));

    const outcome = await extractFileText({ bytes, mimeType: "text/plain" });

    expect(outcome).toMatchObject({ isTruncated: true });
    expect(outcome).toHaveProperty("text.length", 300_000);
  });

  it("does not read the old .doc format", async () => {
    await expect(
      extractFileText({
        bytes: new Uint8Array([1]),
        mimeType: "application/msword",
      })
    ).resolves.toEqual({ status: "unsupported" });
  });

  it.each(["application/pdf", DOCX_MIME_TYPE])(
    "throws for a broken %s",
    async (mimeType) => {
      const bytes = new TextEncoder().encode("not a document");

      await expect(extractFileText({ bytes, mimeType })).rejects.toThrow();
    }
  );
});
