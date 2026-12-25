import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { projectIdInputSchema } from "@/server/api/v1/_schemas/project";

export const KNOWN_PROJECT_FILE_TEXT_STATUSES = [
  "pending",
  "ready",
  "no_text",
  "unsupported",
  "failed",
] as const;

/** `data.reason` of a 409 from `POST /projects/{projectId}/files`. */
export const KNOWN_PROJECT_FILE_CONFLICT_REASONS = [
  "upload_not_found",
  "project_file_limit_reached",
] as const;

export const projectFileConflictDataSchema = z.object({
  reason: openEnum(KNOWN_PROJECT_FILE_CONFLICT_REASONS),
  limit: z.number().int().optional().meta({
    description:
      "How many files a project may have, with `project_file_limit_reached`.",
  }),
});

export const projectFileSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  sizeBytes: z.number().int(),
  mediaType: z.string(),
  url: z.string(),
  createdAt: z.string().meta({ description: "ISO 8601, UTC." }),
  textStatus: openEnum(KNOWN_PROJECT_FILE_TEXT_STATUSES).meta({
    description:
      "Whether the model can read the file: `ready`; `pending` (not read yet); `no_text` (a scan or an empty document); `unsupported` (a `.doc` file); `failed`.",
  }),
  charCount: z.number().int().meta({
    description: "Characters of text read from the file; 0 until `ready`.",
  }),
});

export type ProjectFileDto = z.infer<typeof projectFileSchema>;

export const projectFileListSchema = z.object({
  items: z.array(projectFileSchema),
});

export const attachProjectFileInputSchema = projectIdInputSchema.extend({
  uploadId: z.uuid().meta({
    description:
      "A `ready` upload of the caller's with purpose `project_file`. Sending it again returns the same file.",
  }),
});

export const projectFileIdInputSchema = projectIdInputSchema.extend({
  fileId: z.uuid(),
});
