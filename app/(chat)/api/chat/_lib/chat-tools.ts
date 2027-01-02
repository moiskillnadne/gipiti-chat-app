import type { ToolSet } from "ai";
import type { Session } from "next-auth";
import type { ChatImage } from "@/lib/ai/chat-images";
import { supportsToolCalling } from "@/lib/ai/models";
import {
  createOutboundUrlGuard,
  withOutboundUrlGuard,
} from "@/lib/ai/outbound-url-policy";
import type { TemplateFile } from "@/lib/ai/resolve-latest-template";
import { askUser } from "@/lib/ai/tools/ask-user";
import { calculator } from "@/lib/ai/tools/calculator";
import { extractUrl } from "@/lib/ai/tools/extract-url";
import { generateCsv } from "@/lib/ai/tools/generate-csv";
import { generateDocx } from "@/lib/ai/tools/generate-docx";
import { generateImage } from "@/lib/ai/tools/generate-image";
import { generateMarkdown } from "@/lib/ai/tools/generate-markdown";
import { generatePdf } from "@/lib/ai/tools/generate-pdf";
import { generatePptx } from "@/lib/ai/tools/generate-pptx";
import { generateTxt } from "@/lib/ai/tools/generate-txt";
import { integrationTools } from "@/lib/ai/tools/integration-tools";
import { readChat } from "@/lib/ai/tools/read-chat";
import { readProjectFile } from "@/lib/ai/tools/read-project-file";
import { searchChats } from "@/lib/ai/tools/search-chats";
import { webSearch } from "@/lib/ai/tools/web-search";
import { withSafeToolErrors } from "@/lib/ai/tools/with-safe-tool-errors";
import { hasPrivateToolData } from "@/lib/messages/integration-data";
import type { ChatTurnContext } from "./context";

/**
 * The tool set of a text turn, or undefined for a model without function
 * calling. The set and its order must not change inside a chat: tools are the
 * first block of the provider's cached prompt prefix. Connecting the first or
 * the last service does change it, once, and so does the flag of the search
 * across past chats (the user's own switch does not).
 */
export function buildChatTools(
  ctx: Pick<
    ChatTurnContext,
    | "model"
    | "chatId"
    | "userId"
    | "imageUsageAccumulator"
    | "turnBudget"
    | "webSearchEnabled"
    | "fileProjectId"
  > &
    Partial<
      Pick<
        ChatTurnContext,
        "integrations" | "uiMessages" | "canAskQuestions" | "chatSearch"
      >
    >,
  chatImages: ChatImage[],
  latestTemplate?: TemplateFile
): ToolSet | undefined {
  if (!supportsToolCalling(ctx.model)) {
    return;
  }
  const integrations = ctx.integrations ?? [];
  const messages = ctx.uiMessages ?? [];
  // Also after the last service is disconnected, or the search switched off:
  // what they returned is still in the chat. Every other turn runs the tools
  // exactly as they are.
  const urlGuard =
    integrations.length > 0 || ctx.chatSearch || hasPrivateToolData(messages)
      ? createOutboundUrlGuard(messages)
      : undefined;
  const chatSearchInput = ctx.chatSearch
    ? {
        userId: ctx.userId,
        chatId: ctx.chatId,
        projectId: ctx.chatSearch.projectId,
        isEnabled: ctx.chatSearch.isEnabledBySetting,
        gate: ctx.turnBudget,
        onPrivateData: urlGuard?.markPrivate,
      }
    : undefined;

  // The web tools are typed for a session and read its user id only.
  const toolSession = { user: { id: ctx.userId } } as Session;

  const tools = withSafeToolErrors(
    {
      calculator,
      webSearch: webSearch({
        session: toolSession,
        chatId: ctx.chatId,
        gate: ctx.turnBudget,
        isEnabled: ctx.webSearchEnabled,
      }),
      // Not tied to the search toggle: the user gives the link.
      extractUrl: extractUrl({
        session: toolSession,
        chatId: ctx.chatId,
        gate: ctx.turnBudget,
      }),
      generateImage: generateImage({
        userId: ctx.userId,
        chatId: ctx.chatId,
        usageAccumulator: ctx.imageUsageAccumulator,
        chatImages,
        gate: ctx.turnBudget,
      }),
      generatePdf: generatePdf({
        userId: ctx.userId,
        chatId: ctx.chatId,
      }),
      generateDocx: generateDocx({
        userId: ctx.userId,
        chatId: ctx.chatId,
      }),
      generateMarkdown: generateMarkdown({
        userId: ctx.userId,
        chatId: ctx.chatId,
      }),
      generateTxt: generateTxt({
        userId: ctx.userId,
        chatId: ctx.chatId,
      }),
      generateCsv: generateCsv({
        userId: ctx.userId,
        chatId: ctx.chatId,
      }),
      generatePptx: generatePptx({
        userId: ctx.userId,
        chatId: ctx.chatId,
        template: latestTemplate,
      }),
      // Behind a flag; without it the set is the same as before the tool.
      ...(ctx.canAskQuestions ? { askUser } : {}),
      // Behind a flag too; in the set also when the user switched it off.
      ...(chatSearchInput
        ? {
            searchChats: searchChats(chatSearchInput),
            readChat: readChat(chatSearchInput),
          }
        : {}),
      // After the common tools, and only in chats of a project.
      ...(ctx.fileProjectId
        ? {
            readProjectFile: readProjectFile({
              userId: ctx.userId,
              projectId: ctx.fileProjectId,
              gate: ctx.turnBudget,
            }),
          }
        : {}),
      // Always last, and only with a connected service.
      ...(integrations.length > 0
        ? integrationTools({
            userId: ctx.userId,
            chatId: ctx.chatId,
            integrations,
            gate: ctx.turnBudget,
            onPrivateData: urlGuard?.markPrivate,
          })
        : {}),
    },
    { chatId: ctx.chatId }
  );

  return urlGuard ? withOutboundUrlGuard(tools, urlGuard) : tools;
}
