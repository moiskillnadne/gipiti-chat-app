import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

export const KNOWN_UPLOAD_PURPOSES = [
  "chat_attachment",
  "project_file",
] as const;
export const KNOWN_UPLOAD_STATUSES = ["pending", "ready", "rejected"] as const;

/** `data.reason` of a 400 from the upload endpoints (besides plain validation). */
export const KNOWN_UPLOAD_BAD_REQUEST_REASONS = ["empty_file"] as const;
/** `data.reason` of a 429 from `POST /uploads`. */
export const KNOWN_UPLOAD_TOO_MANY_REQUESTS_REASONS = [
  "rate_limited",
  "too_many_pending",
] as const;
/** `data.reason` of a 413 from the upload endpoints. */
export const KNOWN_UPLOAD_TOO_LARGE_REASONS = ["file_too_large"] as const;
/** `data.reason` of a 415 from the upload endpoints. */
export const KNOWN_UPLOAD_UNSUPPORTED_REASONS = ["unsupported_type"] as const;
/** `data.reason` of a 409 from the upload endpoints. */
export const KNOWN_UPLOAD_CONFLICT_REASONS = ["upload_not_found"] as const;

export const uploadBadRequestDataSchema = z.object({
  reason: openEnum(KNOWN_UPLOAD_BAD_REQUEST_REASONS),
});

export const uploadTooManyRequestsDataSchema = z.object({
  reason: openEnum(KNOWN_UPLOAD_TOO_MANY_REQUESTS_REASONS),
});

export const uploadTooLargeDataSchema = z.object({
  reason: openEnum(KNOWN_UPLOAD_TOO_LARGE_REASONS),
  maxSizeBytes: z.number().int().meta({
    description: "The largest file this kind of upload accepts, in bytes.",
  }),
});

export const uploadUnsupportedTypeDataSchema = z.object({
  reason: openEnum(KNOWN_UPLOAD_UNSUPPORTED_REASONS),
});

export const uploadConflictDataSchema = z.object({
  reason: openEnum(KNOWN_UPLOAD_CONFLICT_REASONS),
});

export const uploadIdInputSchema = z.object({ uploadId: z.uuid() });

/** Postgres refuses a NUL character in text, which would be a 500. */
const hasNoNul = (value: string): boolean => !value.includes("\u0000");
const NUL_MESSAGE = "Must not contain a NUL character.";

const MAX_FILENAME_LENGTH = 255;
const MAX_MEDIA_TYPE_LENGTH = 128;

export const startUploadInputSchema = z.object({
  purpose: z.enum(KNOWN_UPLOAD_PURPOSES).meta({
    description:
      "`chat_attachment` (up to 10 MB) or `project_file` (up to 25 MB).",
  }),
  filename: z
    .string()
    .min(1)
    .max(MAX_FILENAME_LENGTH)
    .refine(hasNoNul, NUL_MESSAGE)
    .meta({ description: "The file's name, as the user knows it." }),
  sizeBytes: z.number().int().min(0).meta({
    description:
      "The size of the file in bytes. 0 is answered with 400 `empty_file`.",
  }),
  mediaType: z
    .string()
    .max(MAX_MEDIA_TYPE_LENGTH)
    .refine(hasNoNul, NUL_MESSAGE)
    .optional()
    .meta({
      description:
        "The type the device reports. Text files are recognised by their extension, so for them it may be left out; for other files a known extension stands in for a missing type.",
    }),
});

export const uploadRequestSchema = z.object({
  method: z.string().meta({ description: "The HTTP method, `PUT`." }),
  url: z.string(),
  headers: z.record(z.string(), z.string()).meta({
    description:
      "Send all of them, unchanged, with the file's bytes as the body.",
  }),
  fallbackUrl: z.string().optional().meta({
    description:
      "The file store's own URL for the same file, present only when `url` goes through our proxy. It takes the same method and headers; use it when `url` does not answer. A file is written once, so a second attempt is refused if the first one arrived: call `complete` either way.",
  }),
});

export const startUploadOutputSchema = z.object({
  id: z.uuid(),
  status: openEnum(KNOWN_UPLOAD_STATUSES),
  mediaType: z.string().meta({
    description: "The type the file is stored with; the request carries it.",
  }),
  maxSizeBytes: z.number().int(),
  expiresAt: z.string().meta({
    description: "ISO 8601, UTC. After it the request is refused.",
  }),
  upload: uploadRequestSchema,
});

export type StartUploadDto = z.infer<typeof startUploadOutputSchema>;

export const completeUploadOutputSchema = z.object({
  id: z.uuid(),
  status: openEnum(KNOWN_UPLOAD_STATUSES),
  url: z.string(),
  name: z.string(),
  mediaType: z.string(),
  sizeBytes: z.number().int(),
  isTruncated: z.boolean().meta({
    description:
      "`true` when the model will see only the first part of a text file.",
  }),
});

export type CompleteUploadDto = z.infer<typeof completeUploadOutputSchema>;
