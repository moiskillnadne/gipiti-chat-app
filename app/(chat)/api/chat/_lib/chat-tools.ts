import type { ToolSet } from "ai";
import { supportsToolCalling } from "@/lib/ai/models";
import type { TemplateFile } from "@/lib/ai/resolve-latest-template";
import { calculator } from "@/lib/ai/tools/calculator";
import { extractUrl } from "@/lib/ai/tools/extract-url";
import { generateCsv } from "@/lib/ai/tools/generate-csv";
import { generateDocx } from "@/lib/ai/tools/generate-docx";
import { generateImage } from "@/lib/ai/tools/generate-image";
import { generateMarkdown } from "@/lib/ai/tools/generate-markdown";
import { generatePdf } from "@/lib/ai/tools/generate-pdf";
import { generatePptx } from "@/lib/ai/tools/generate-pptx";
import { generateTxt } from "@/lib/ai/tools/generate-txt";
import { readProjectFile } from "@/lib/ai/tools/read-project-file";
import { webSearch } from "@/lib/ai/tools/web-search";
import { withSafeToolErrors } from "@/lib/ai/tools/with-safe-tool-errors";
import type { ChatTurnContext } from "./context";

/**
 * The tool set of a text turn, or undefined for a model without function
 * calling. The set and its order must not change inside a chat: tools are the
 * first block of the provider's cached prompt prefix.
 */
export function buildChatTools(
  ctx: Pick<
    ChatTurnContext,
    | "model"
    | "session"
    | "chatId"
    | "userId"
    | "imageUsageAccumulator"
    | "turnBudget"
    | "webSearchEnabled"
    | "fileProjectId"
  >,
  latestImageUrl: string | undefined,
  latestTemplate?: TemplateFile
): ToolSet | undefined {
  return supportsToolCalling(ctx.model)
    ? withSafeToolErrors(
        {
          calculator,
          webSearch: webSearch({
            session: ctx.session,
            chatId: ctx.chatId,
            gate: ctx.turnBudget,
            isEnabled: ctx.webSearchEnabled,
          }),
          // Not tied to the search toggle: the user gives the link.
          extractUrl: extractUrl({
            session: ctx.session,
            chatId: ctx.chatId,
            gate: ctx.turnBudget,
          }),
          generateImage: generateImage({
            userId: ctx.userId,
            chatId: ctx.chatId,
            usageAccumulator: ctx.imageUsageAccumulator,
            latestImageUrl,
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
          // Always last, and only in chats of a project.
          ...(ctx.fileProjectId
            ? {
                readProjectFile: readProjectFile({
                  userId: ctx.userId,
                  projectId: ctx.fileProjectId,
                  gate: ctx.turnBudget,
                }),
              }
            : {}),
        },
        { chatId: ctx.chatId }
      )
    : undefined;
}
