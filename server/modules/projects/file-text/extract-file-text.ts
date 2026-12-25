import "server-only";

import { DOCX_MIME_TYPE } from "@/lib/ai/docx-extract";
import { decodeTextFile } from "@/lib/ai/text-attachments";
import { DOC_MIME_TYPE, MAX_FILE_TEXT_CHARS } from "./file-text-limits";
import { sliceText } from "./text-slices";

export const PDF_MIME_TYPE = "application/pdf";

export type ExtractedText =
  | { status: "ready"; text: string; isTruncated: boolean }
  /** Nothing to read: a scan, or an empty document. */
  | { status: "no_text" }
  /** A format nothing here can read. */
  | { status: "unsupported" };

/** Pages are read until the text is long enough to be cut anyway. */
const extractPdfText = async (bytes: Uint8Array): Promise<string> => {
  // Loaded on demand: pdf.js must not weigh on the routes that only attach.
  const { getDocumentProxy } = await import("unpdf");
  // A copy: pdf.js takes the buffer over.
  const document = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const pages: string[] = [];
    let length = 0;
    for (
      let number = 1;
      number <= document.numPages && length <= MAX_FILE_TEXT_CHARS;
      number += 1
    ) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) =>
          "str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : ""
        )
        .join("")
        .trim();
      pages.push(pageText);
      length += pageText.length;
    }
    return pages.filter(Boolean).join("\n\n");
  } finally {
    await document.loadingTask.destroy();
  }
};

const extractWordText = async (bytes: Uint8Array): Promise<string> => {
  const { default: mammoth } = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return result.value;
};

const readText = async (
  bytes: Uint8Array,
  mimeType: string
): Promise<string> => {
  if (mimeType === PDF_MIME_TYPE) {
    return await extractPdfText(bytes);
  }
  if (mimeType === DOCX_MIME_TYPE) {
    return await extractWordText(bytes);
  }
  return decodeTextFile(bytes);
};

/**
 * The text of a project file of an accepted type: PDF (its text layer), .docx,
 * and text files. Throws for a file that cannot be parsed.
 */
export const extractFileText = async ({
  bytes,
  mimeType,
}: {
  bytes: Uint8Array;
  mimeType: string;
}): Promise<ExtractedText> => {
  if (mimeType === DOC_MIME_TYPE) {
    return { status: "unsupported" };
  }
  // Postgres refuses NUL in text. NFC, so that a search finds "ё" and "й"
  // that a PDF stores as two characters.
  const text = (await readText(bytes, mimeType))
    .replaceAll("\u0000", "")
    .normalize("NFC");
  if (text.trim() === "") {
    return { status: "no_text" };
  }
  const isTruncated = text.length > MAX_FILE_TEXT_CHARS;
  return {
    status: "ready",
    text: isTruncated ? sliceText(text, 0, MAX_FILE_TEXT_CHARS) : text,
    isTruncated,
  };
};
