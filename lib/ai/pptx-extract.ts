import "server-only";

import { isPresentationMediaType } from "@/lib/attachments/presentation-types";
import { parseInWorker } from "@/server/modules/document-parser/parse-in-worker";
import type { ChatMessage } from "../types";
import {
  attachDocumentsForModel,
  CHAT_PARSE_TIMEOUT_MS,
  type DocumentReader,
} from "./document-attachments";
import { createDocumentTextCache } from "./document-text-cache";

const MAX_EXTRACTED_CHARS = 200_000;

const TEMPLATE_HINT =
  "[Последнюю прикреплённую презентацию можно взять шаблоном оформления: generatePptx с useTemplate: true.]";

export const pptxTextCache = createDocumentTextCache();

/**
 * The text of a presentation slide by slide, with tables and speaker notes.
 * The same file always gives the same text, which the prompt cache needs.
 */
export async function extractPptxText(
  buffer: Buffer,
  signal: AbortSignal = new AbortController().signal
): Promise<string> {
  const text = await parseInWorker({
    kind: "pptx-text",
    bytes: buffer,
    maxChars: MAX_EXTRACTED_CHARS,
    priority: "turn",
    signal,
    timeoutMs: CHAT_PARSE_TIMEOUT_MS,
  });
  if (text.length > MAX_EXTRACTED_CHARS) {
    return `${text.slice(0, MAX_EXTRACTED_CHARS)}\n\n[презентация обрезана: текст слишком длинный]`;
  }
  return text || "[В презентации нет слайдов.]";
}

/** A model without tools is not told about a tool it cannot call. */
const createPptxReader = ({
  canUseTemplate,
}: {
  canUseTemplate: boolean;
}): DocumentReader => ({
  name: "PPTX",
  isMediaType: isPresentationMediaType,
  fallbackFilename: "презентация.pptx",
  cache: pptxTextCache,
  extract: extractPptxText,
  describe: (text, label) => {
    const hint = canUseTemplate ? `\n\n${TEMPLATE_HINT}` : "";
    return `Содержимое презентации "${label}":\n\n${text}${hint}`;
  },
});

/** Replace every presentation file part with its content, for the model. */
export const attachPptxContentForModel = (
  messages: ChatMessage[],
  {
    canUseTemplate,
    abortSignal,
  }: { canUseTemplate: boolean; abortSignal?: AbortSignal }
): Promise<ChatMessage[]> =>
  attachDocumentsForModel(messages, [createPptxReader({ canUseTemplate })], {
    abortSignal,
  });
