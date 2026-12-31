import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import {
  pageOutputSchema,
  pageQuerySchema,
} from "@/server/api/_kit/pagination";

/** `data.reason` of a 400 from `GET /chats`. */
export const KNOWN_CHAT_LIST_BAD_REQUEST_REASONS = ["invalid_cursor"] as const;

export const chatListBadRequestDataSchema = z.object({
  reason: openEnum(KNOWN_CHAT_LIST_BAD_REQUEST_REASONS),
});

export const chatSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  createdAt: z.string().meta({ description: "ISO 8601, UTC." }),
  projectId: z.uuid().nullable().meta({
    description: "The project the chat belongs to.",
  }),
  lastMessageAt: z.string().nullable().meta({
    description:
      "When the chat was last active, kept only for a chat of a project: `null` otherwise. ISO 8601, UTC.",
  }),
  modelId: z.string().nullable().optional().meta({
    description:
      "The model the chat is bound to: its next turn runs on it. `null` when the next turn takes the model it names (nothing recorded yet, or the chat's model is retired).",
  }),
});

export type ChatDto = z.infer<typeof chatSchema>;

const MAX_SEARCH_LENGTH = 200;

export const chatListInputSchema = pageQuerySchema.extend({
  query: z
    .string()
    .trim()
    .min(1)
    .max(MAX_SEARCH_LENGTH)
    // Postgres refuses a NUL character in text, which would be a 500.
    .refine((value) => !value.includes("\u0000"))
    .optional()
    .meta({
      description:
        "Only chats whose title contains this text, in any letter case, with `е` and `ё` as one letter. Every other character is taken literally.",
    }),
  inProject: z.enum(["true", "false"]).optional().meta({
    description: "`true` returns only chats that belong to a project.",
  }),
});

export const chatListSchema = pageOutputSchema(chatSchema);

export const chatIdInputSchema = z.object({ chatId: z.uuid() });

/** `data.reason` of a 409 from `PATCH /chats/{chatId}`. */
export const KNOWN_CHAT_CONFLICT_REASONS = ["project_archived"] as const;

export const chatConflictDataSchema = z.object({
  reason: openEnum(KNOWN_CHAT_CONFLICT_REASONS),
});

const MAX_TITLE_LENGTH = 200;

export const updateChatInputSchema = chatIdInputSchema
  .extend({
    projectId: z.uuid().nullable().optional().meta({
      description:
        "The project to move the chat to, or `null` to take it out of its project. Left out: the chat stays where it is.",
    }),
    title: z
      .string()
      .trim()
      .min(1)
      .max(MAX_TITLE_LENGTH)
      // Postgres refuses a NUL character in text, which would be a 500.
      .refine((value) => !value.includes("\u0000"))
      .optional()
      .meta({ description: "The new title of the chat." }),
  })
  .refine(
    ({ projectId, title }) => projectId !== undefined || title !== undefined,
    { message: "Send `projectId`, `title` or both." }
  );

/**
 * The two DELETE routes that take a query use the `detailed` input structure:
 * for a DELETE, oRPC's default (`compact`) reads what is not in the path from
 * the request body, and these values belong in the query string.
 */
export const deleteAllChatsInputSchema = z.object({
  query: z.object({
    confirm: z.enum(["true"]).meta({
      description:
        "Must be exactly `true`. A guard against deleting every chat by a stray request.",
    }),
  }),
});

export const chatVoteSchema = z.object({
  messageId: z.uuid(),
  isUpvoted: z.boolean().meta({
    description: "`true` for a thumbs up, `false` for a thumbs down.",
  }),
});

export const chatVoteListSchema = z.object({ items: z.array(chatVoteSchema) });

export const setMessageVoteInputSchema = chatIdInputSchema.extend({
  messageId: z.uuid(),
  isUpvoted: z.boolean().meta({
    description: "`true` for a thumbs up, `false` for a thumbs down.",
  }),
});

export const removeMessagesFromInputSchema = z.object({
  params: chatIdInputSchema,
  query: z.object({
    fromMessageId: z.uuid().meta({
      description:
        "This message and every later message of the chat are deleted.",
    }),
  }),
});
