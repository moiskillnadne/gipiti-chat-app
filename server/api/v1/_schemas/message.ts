import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import {
  pageOutputSchema,
  pageQuerySchema,
} from "@/server/api/_kit/pagination";

/**
 * A message part is ONE flat object, not a union: a generated native client
 * cannot decode a variant it does not know, and a new variant of a union is a
 * breaking change of the spec. `type` says which of the optional fields are
 * set; a new kind of part adds a value and, at most, optional fields.
 */
export const KNOWN_MESSAGE_ROLES = ["user", "assistant", "system"] as const;

export const KNOWN_PART_TYPES = [
  "text",
  "reasoning",
  "file",
  "source-url",
  "tool-webSearch",
  "tool-extractUrl",
  "tool-readProjectFile",
  "tool-calculator",
  "tool-findIntegrationTools",
  "tool-callIntegrationTool",
  "tool-askUser",
  "tool-searchChats",
  "tool-readChat",
  "tool-generateImage",
  "tool-generatePdf",
  "tool-generateDocx",
  "tool-generateMarkdown",
  "tool-generateTxt",
  "tool-generateCsv",
  "tool-generatePptx",
  "data-mediaGeneration",
  "data-imageGenerationFinish",
  "data-videoGenerationFinish",
  "data-interrupted",
  "data-balanceNotice",
  "unknown",
] as const;

export const KNOWN_TOOL_STATES = [
  "input-streaming",
  "input-available",
  "output-available",
  "output-error",
] as const;

const askedQuestionSchema = z.object({
  question: z.string(),
  options: z.array(
    z.object({ label: z.string(), description: z.string().optional() })
  ),
  isMultiple: z.boolean().optional(),
});

const toolInputSchema = z.object({
  query: z.string().optional(),
  page: z.number().int().optional(),
  urls: z.array(z.string()).optional(),
  file: z.string().optional(),
  expression: z.string().optional(),
  service: z.string().optional(),
  tool: z.string().optional(),
  prompt: z.string().optional(),
  title: z.string().optional(),
  questions: z.array(askedQuestionSchema).optional(),
});

const toolOutputSchema = z.object({
  error: z.string().optional().meta({
    description:
      "Set when the call did not work. A short mark (`failed`), never the text of the error.",
  }),
  refusalReason: openEnum(["balance", "disabled", "limit"]).optional(),
  isEmailBonusOffered: z.boolean().optional().meta({
    description: "Confirming the email would add a bonus.",
  }),
  status: openEnum([
    "shown",
    "pending",
    "running",
    "succeeded",
    "failed",
    "denied",
    "expired",
    "unknown",
    "gone",
  ])
    .optional()
    .meta({
      description:
        "One of: shown, pending, running, succeeded, failed, denied, expired, unknown, gone; clients must accept other values. `shown`: questions were put to the user. The rest is what became of a change in a connected service: `pending` waits for the user, who approves or declines it (see `actionId`); `unknown`: sent, and nobody knows how it ended; `gone`: no longer kept.",
    }),
  actionId: z.guid().optional().meta({
    description:
      "Only for a change in a connected service that is `pending`: read it with `GET /me/integration-actions/{actionId}`, show what will be done and answer with `POST .../decision`. A turn's stream, also a message inside `data-appendMessage`, gives the id with `status: awaiting_confirmation`; such a change may already be decided or expired, so read its `state` first.",
  }),
  results: z
    .array(
      z.object({
        url: z.string(),
        title: z.string().optional(),
        success: z.boolean().optional(),
      })
    )
    .optional(),
  fileName: z.string().optional(),
  scope: openEnum(["account", "project"]).optional().meta({
    description:
      "One of: account, project; clients must accept other values. Which past chats were looked into: those outside projects, or the project's.",
  }),
  chats: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().optional(),
        lastMessageAt: z.string().optional(),
      })
    )
    .optional()
    .meta({ description: "The past chats a search found." }),
  chatId: z.string().optional().meta({
    description: "The past chat that was read.",
  }),
  lastMessageAt: z.string().optional().meta({
    description: "ISO 8601, UTC: the last message of the chat that was read.",
  }),
  isDeleted: z.boolean().optional().meta({
    description: "The chat that was read has been deleted since.",
  }),
  result: z.string().optional(),
  formatted: z.string().optional(),
  title: z.string().optional(),
  imageUrl: z.string().optional(),
  pdfUrl: z.string().optional(),
  docxUrl: z.string().optional(),
  markdownUrl: z.string().optional(),
  txtUrl: z.string().optional(),
  csvUrl: z.string().optional(),
  pptxUrl: z.string().optional(),
});

const partDataSchema = z.object({
  documentId: z.string().optional(),
  mediaType: openEnum(["image", "video"]).optional(),
  status: openEnum(["generating", "done", "error", "stopped"]).optional(),
  prompt: z.string().optional(),
  modelId: z.string().optional(),
  url: z.string().optional(),
  durationSeconds: z.number().optional(),
  errorMessage: z.string().optional(),
  aspectRatio: z.string().optional(),
  generationId: z.string().optional().meta({
    description: "Send it as `previousGenerationId` to edit this picture.",
  }),
  responseId: z.string().optional(),
  imageUrl: z.string().optional(),
  videoUrl: z.string().optional(),
  userPrompt: z.string().optional(),
  reason: openEnum(["user", "time_limit", "stalled"]).optional(),
  kind: openEnum(["empty", "cut"]).optional().meta({
    description:
      "One of: empty, cut; clients must accept other values. Of `data-balanceNotice`: the balance is over, or it cut the answer short.",
  }),
  isEmailBonusOffered: z.boolean().optional().meta({
    description: "Confirming the email would add a bonus.",
  }),
});

export const messagePartSchema = z.object({
  type: openEnum(KNOWN_PART_TYPES),
  originalType: z.string().optional().meta({
    description:
      "Only for `unknown`: the stored type of a part this API cannot show.",
  }),
  text: z.string().optional(),
  url: z.string().optional(),
  mediaType: z.string().optional(),
  filename: z.string().optional(),
  name: z.string().optional().meta({
    description: "The file name again, under the key a turn requires.",
  }),
  size: z.number().int().optional(),
  sourceId: z.string().optional(),
  title: z.string().optional(),
  toolCallId: z.string().optional(),
  state: openEnum(KNOWN_TOOL_STATES).optional(),
  errorText: z.string().optional(),
  id: z.string().optional(),
  input: toolInputSchema.optional(),
  output: toolOutputSchema.optional(),
  data: partDataSchema.optional(),
});

export type MessagePartDto = z.infer<typeof messagePartSchema>;
export type ToolInputDto = z.infer<typeof toolInputSchema>;
export type ToolOutputDto = z.infer<typeof toolOutputSchema>;
export type PartDataDto = z.infer<typeof partDataSchema>;

export const messageSchema = z.object({
  // Not `uuid()`: some stored ids are not RFC 9562 ones.
  id: z.guid(),
  role: openEnum(KNOWN_MESSAGE_ROLES),
  createdAt: z.string().meta({ description: "ISO 8601, UTC." }),
  modelId: z.string().nullable().meta({
    description:
      "The model that wrote the message; `null` for a user's message and where none was recorded.",
  }),
  parts: z.array(messagePartSchema),
});

export type MessageDto = z.infer<typeof messageSchema>;

export const messageListInputSchema = pageQuerySchema.extend({
  chatId: z.uuid(),
});

export const messageListSchema = pageOutputSchema(messageSchema);
