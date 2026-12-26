import "server-only";

import { DOCX_MIME_TYPE } from "@/lib/ai/docx-mime-type";
import { decodeTextFile } from "@/lib/ai/text-attachments";
import { parseInWorker } from "@/server/modules/document-parser/parse-in-worker";
import { DOC_MIME_TYPE, MAX_FILE_TEXT_CHARS } from "./file-text-limits";
import { sliceText } from "./text-slices";

export const PDF_MIME_TYPE = "application/pdf";

export type ExtractedText =
  | { status: "ready"; text: string; isTruncated: boolean }
  /** Nothing to read: a scan, or an empty document. */
  | { status: "no_text" }
  /** A format nothing here can read. */
  | { status: "unsupported" };

const readText = async (
  bytes: Uint8Array,
  mimeType: string,
  signal: AbortSignal
): Promise<string> => {
  if (mimeType === PDF_MIME_TYPE || mimeType === DOCX_MIME_TYPE) {
    return await parseInWorker({
      kind: mimeType === PDF_MIME_TYPE ? "pdf" : "docx",
      bytes,
      maxChars: MAX_FILE_TEXT_CHARS,
      priority: "background",
      signal,
    });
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
  signal,
}: {
  bytes: Uint8Array;
  mimeType: string;
  /** Kills the parsing of a PDF or .docx. */
  signal: AbortSignal;
}): Promise<ExtractedText> => {
  if (mimeType === DOC_MIME_TYPE) {
    return { status: "unsupported" };
  }
  // Postgres refuses NUL in text. NFC, so that a search finds "ё" and "й"
  // that a PDF stores as two characters.
  const text = (await readText(bytes, mimeType, signal))
    // A large text file is not walked past what can be kept of it.
    .slice(0, MAX_FILE_TEXT_CHARS * 2)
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
