/**
 * The .docx files and presentations of a chat, read in one pass: they share
 * one deadline and one parse at a time.
 */

import "server-only";

import type { ChatMessage } from "../types";
import { attachDocumentsForModel } from "./document-attachments";
import { docxReader } from "./docx-extract";
import { createPptxReader } from "./pptx-extract";

export const attachOfficeContentForModel = (
  messages: ChatMessage[],
  {
    canUseTemplate,
    abortSignal,
  }: { canUseTemplate: boolean; abortSignal?: AbortSignal }
): Promise<ChatMessage[]> =>
  attachDocumentsForModel(
    messages,
    [docxReader, createPptxReader({ canUseTemplate })],
    { abortSignal }
  );
