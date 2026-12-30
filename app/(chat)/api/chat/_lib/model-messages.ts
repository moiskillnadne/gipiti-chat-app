import { convertToModelMessages, type ModelMessage } from "ai";
import { labelUserPhotos } from "@/lib/ai/chat-images";
import { supportsToolCalling } from "@/lib/ai/models";
import { attachOfficeContentForModel } from "@/lib/ai/office-extract";
import { omitUnsupportedPdfs } from "@/lib/ai/pdf-attachments";
import {
  buildContextMessage,
  type MemoryContextInput,
  type ProjectContextInput,
  type RequestHints,
} from "@/lib/ai/prompts";
import { attachTextContentForModel } from "@/lib/ai/text-attachments";
import { LOOKUP_REPLAY_TOOLS } from "@/lib/ai/tools/lookup-model-output";
import type { ChatMessage } from "@/lib/types";
import { sanitizeFilePartsForModel } from "@/server/modules/chat/drop-unparsable-file-parts";
import { fitImagesForModel } from "@/server/modules/chat/fit-images-for-model";

/**
 * `convertToModelMessages` can emit an assistant message with no content — e.g.
 * a multi-step turn whose leading parts are UI-data/step markers, or a prior
 * failed turn persisted as data-only. Gemini rejects empty content with a 400
 * "must include at least one parts field", so these are dropped before
 * streaming. (GIPITI-82)
 */
function isEmptyAssistantMessage(message: ModelMessage): boolean {
  return (
    message.role === "assistant" &&
    Array.isArray(message.content) &&
    message.content.length === 0
  );
}

type ModelMessagesInput = {
  uiMessages: ChatMessage[];
  model: string;
  chatId: string;
  requestHints: RequestHints;
  projectContext: ProjectContextInput | null;
  memory?: MemoryContextInput | null;
  /** Stops the image downloads and the documents when the turn is stopped. */
  abortSignal?: AbortSignal;
};

/**
 * The `messages` of a text turn's first request: the sanitized UI history
 * converted for the model, with the leading context message.
 */
export async function buildModelMessages({
  uiMessages,
  model,
  chatId,
  requestHints,
  projectContext,
  memory,
  abortSignal,
}: ModelMessagesInput): Promise<ModelMessage[]> {
  // Static system prompt + dynamic context as a leading message keeps the
  // system block byte-identical across users so the Gateway cache prefix is
  // shared. Per-user data (geolocation, memory, project) lives in the leading context
  // message, which must stay byte-stable for the chat.
  // Replace uploaded .docx, presentation and text (.md/.txt/code) attachments
  // with their extracted text so the model can read them (providers only accept images and
  // PDFs as file parts). The stored user message keeps its file part, so the UI
  // still shows the attachment chip.
  // A model that rejects PDFs gets a text note in place of every PDF part.
  // Photos are labelled for `generateImage`, before any part is dropped or
  // replaced, so the numbers agree with `listChatImages` of the same messages.
  const labelledMessages = supportsToolCalling(model)
    ? labelUserPhotos(uiMessages)
    : uiMessages;
  const withDocuments = await attachOfficeContentForModel(
    omitUnsupportedPdfs(labelledMessages, model),
    { canUseTemplate: supportsToolCalling(model), abortSignal }
  );
  const messagesForModel = await attachTextContentForModel(withDocuments);
  // A message the user stopped mid tool call must not replay the dangling call.
  const convertedMessages = await convertToModelMessages(
    sanitizeFilePartsForModel(messagesForModel, chatId),
    {
      ignoreIncompleteToolCalls: true,
      // Search results are sent as the live step sent them.
      tools: LOOKUP_REPLAY_TOOLS,
    }
  );
  // An image over an Anthropic route's limits is shrunk for this request only.
  const fittedMessages = await fitImagesForModel(convertedMessages, {
    modelId: model,
    chatId,
    abortSignal,
  });
  const baseMessages = fittedMessages.filter(
    (message) => !isEmptyAssistantMessage(message)
  );
  const contextMessage = buildContextMessage({
    requestHints,
    projectContext,
    memory,
  });
  const chatMessages = contextMessage
    ? [contextMessage, ...baseMessages]
    : baseMessages;
  return chatMessages;
}
