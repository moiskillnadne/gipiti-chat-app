import "server-only";

import { parseInWorker } from "@/server/modules/document-parser/parse-in-worker";
import type { ChatMessage } from "../types";
import {
  attachDocumentsForModel,
  CHAT_PARSE_TIMEOUT_MS,
  type DocumentReader,
} from "./document-attachments";
import { DOCX_MIME_TYPE } from "./docx-mime-type";
import { docxTextCache } from "./docx-text-cache";

/** Cap the injected text so a huge document can't blow up the token budget. */
const MAX_EXTRACTED_CHARS = 200_000;

/**
 * Extract a .docx buffer into structured HTML the model can read. mammoth keeps
 * headings, lists, tables and bold/italic as HTML tags; embedded images are
 * dropped to a placeholder so they don't bloat the prompt with base64. Output is
 * length-capped. Parsed in the guarded worker: rejects with
 * `DocumentParseError`.
 */
export async function extractDocxText(
  buffer: Buffer,
  signal: AbortSignal = new AbortController().signal
): Promise<string> {
  const html = await parseInWorker({
    kind: "docx-html",
    bytes: buffer,
    maxChars: MAX_EXTRACTED_CHARS,
    priority: "turn",
    signal,
    timeoutMs: CHAT_PARSE_TIMEOUT_MS,
  });
  if (html.length > MAX_EXTRACTED_CHARS) {
    return `${html.slice(0, MAX_EXTRACTED_CHARS)}\n\n[документ обрезан: текст слишком длинный]`;
  }
  return html;
}

/** LLM providers can't read .docx natively the way they read PDFs. */
export const docxReader: DocumentReader = {
  name: "DOCX",
  isMediaType: (mediaType) => mediaType === DOCX_MIME_TYPE,
  fallbackFilename: "документ.docx",
  cache: docxTextCache,
  extract: extractDocxText,
  describe: (text, label) => `Содержимое документа "${label}":\n\n${text}`,
};

/** Replace every .docx file part with its content: see `attachDocumentsForModel`. */
export const attachDocxContentForModel = (
  messages: ChatMessage[],
  options: { abortSignal?: AbortSignal } = {}
): Promise<ChatMessage[]> =>
  attachDocumentsForModel(messages, [docxReader], options);
