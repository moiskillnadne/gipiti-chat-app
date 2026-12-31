import { z } from "zod/v4";

/** Closed on input: a reason that is not listed is a 400. */
export const MESSAGE_REPORT_REASONS = [
  "illegal",
  "sexual",
  "violence",
  "hate",
  "self_harm",
  "deception",
  "privacy",
  "other",
] as const;

const MAX_COMMENT_LENGTH = 1000;

export const reportMessageInputSchema = z.object({
  chatId: z.uuid(),
  messageId: z.uuid(),
  reason: z.enum(MESSAGE_REPORT_REASONS).meta({
    description: "What is wrong with the answer.",
  }),
  comment: z
    .string()
    .trim()
    .max(MAX_COMMENT_LENGTH)
    // Postgres refuses a NUL character in text, which would be a 500.
    .refine((value) => !value.includes("\u0000"))
    .optional()
    .meta({
      description: "The user's own words. An empty one counts as none.",
    }),
});
