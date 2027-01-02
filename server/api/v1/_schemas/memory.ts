import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

export const KNOWN_MEMORY_FACT_KINDS = [
  "goal",
  "decision",
  "constraint",
  "preference",
  "person",
  "fact",
] as const;

export const KNOWN_MEMORY_FACT_ORIGINS = ["chat", "user"] as const;

/** `data.reason` of a 400 from the fact writes. */
export const KNOWN_MEMORY_BAD_REQUEST_REASONS = [
  "invalid_text",
  "unexpected_query",
  "unexpected_project",
  "chat_search_unavailable",
] as const;

/** `data.reason` of a 404 from `PATCH /memory/facts/{factId}`. */
export const KNOWN_MEMORY_NOT_FOUND_REASONS = [
  "fact_not_found",
  "project_not_found",
] as const;

/** `data.reason` of a 403 from every memory endpoint. */
export const KNOWN_MEMORY_FORBIDDEN_REASONS = [
  "memory_unavailable",
  "cross_site_request",
] as const;

/** `data.reason` of a 409 from the fact writes. */
export const KNOWN_MEMORY_CONFLICT_REASONS = [
  "memory_full",
  "fact_exists",
] as const;

export const memoryBadRequestDataSchema = z.object({
  reason: openEnum(KNOWN_MEMORY_BAD_REQUEST_REASONS),
});

export const memoryNotFoundDataSchema = z.object({
  reason: openEnum(KNOWN_MEMORY_NOT_FOUND_REASONS),
});

export const memoryForbiddenDataSchema = z.object({
  reason: openEnum(KNOWN_MEMORY_FORBIDDEN_REASONS),
});

export const memoryConflictDataSchema = z.object({
  reason: openEnum(KNOWN_MEMORY_CONFLICT_REASONS),
  limit: z.number().int().optional().meta({
    description: "With `memory_full`: how many facts one memory may hold.",
  }),
});

const memoryStateSchema = z.object({
  isEnabled: z.boolean().meta({
    description: "Whether chats are read into this memory.",
  }),
  factCount: z.number().int(),
});

export const memoryListSchema = z.object({
  account: memoryStateSchema,
  projects: z.array(memoryStateSchema.extend({ projectId: z.uuid() })),
});

export const memoryFactSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  kind: openEnum(KNOWN_MEMORY_FACT_KINDS),
  origin: openEnum(KNOWN_MEMORY_FACT_ORIGINS).meta({
    description:
      "`chat`: found in a chat. `user`: written or changed by the user.",
  }),
  sourceChat: z.object({ id: z.uuid(), title: z.string() }).nullable().meta({
    description:
      "The chat the fact was found in; `null` for a fact of the user's and once the chat is deleted.",
  }),
  createdAt: z.string().meta({ description: "ISO 8601, UTC." }),
  updatedAt: z.string().meta({ description: "ISO 8601, UTC." }),
});

export type MemoryFactDto = z.infer<typeof memoryFactSchema>;

export const memorySchema = z.object({
  isEnabled: z.boolean(),
  isChatSearchEnabled: z.boolean().optional().meta({
    description:
      "Whether the model may search and read past chats: one setting of the account, the same with `projectId`. Absent when the account has no such search; show no switch then.",
  }),
  items: z.array(memoryFactSchema),
  limit: z.number().int().meta({
    description: "How many facts one memory may hold.",
  }),
});

export type MemoryDto = z.infer<typeof memorySchema>;

const factTextField = z.string().meta({
  description:
    "1 to 240 characters once trimmed, with runs of spaces, line breaks and control characters as one space. 400 `invalid_text` otherwise.",
});

const memoryQuerySchema = z.object({
  projectId: z.uuid().optional().meta({
    description: "The project; without it, the account memory.",
  }),
});

export const getMemoryInputSchema = memoryQuerySchema;

export const updateMemoryInputSchema = z.object({
  query: memoryQuerySchema.optional(),
  body: z
    .object({
      isEnabled: z.boolean().optional(),
      isChatSearchEnabled: z.boolean().optional().meta({
        description:
          "The account's search of past chats. Without `projectId` only: 400 `unexpected_project` otherwise, and `chat_search_unavailable` when the account has no such search.",
      }),
    })
    .refine(
      ({ isEnabled, isChatSearchEnabled }) =>
        isEnabled !== undefined || isChatSearchEnabled !== undefined,
      "Send `isEnabled`, `isChatSearchEnabled` or both."
    ),
});

/** Strict: a misspelt `projectId` must not put a fact in the account memory. */
export const createMemoryFactInputSchema = z.strictObject({
  text: factTextField,
  projectId: z.uuid().nullable().optional().meta({
    description: "The project; absent or `null` is the account memory.",
  }),
});

export const memoryFactIdInputSchema = z.object({ factId: z.uuid() });

export const updateMemoryFactInputSchema = memoryFactIdInputSchema
  .extend({
    text: factTextField.optional(),
    projectId: z.uuid().nullable().optional().meta({
      description:
        "Moves the fact: to that project, or with `null` to the account memory.",
    }),
  })
  .refine(
    ({ text, projectId }) => text !== undefined || projectId !== undefined,
    "Send `text`, `projectId` or both."
  );

export const clearMemoryInputSchema = z.object({
  query: memoryQuerySchema.extend({
    confirm: z.enum(["true"]).meta({
      description:
        "Must be exactly `true`. A guard against clearing a memory by a stray request.",
    }),
  }),
});
