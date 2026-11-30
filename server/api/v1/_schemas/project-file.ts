import { z } from "zod/v4";

import { projectIdInputSchema } from "@/server/api/v1/_schemas/project";

export const projectFileSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  sizeBytes: z.number().int(),
  mediaType: z.string(),
  url: z.string(),
  createdAt: z.string().meta({ description: "ISO 8601, UTC." }),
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
