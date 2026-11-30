import type { ProjectFileDto } from "@/server/api/v1/_schemas/project-file";

type ProjectFileRow = {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  blobUrl: string;
  createdAt: Date;
};

/** Leaves out the owner, the project and the store's pathname. */
export const toProjectFileDto = (row: ProjectFileRow): ProjectFileDto => ({
  id: row.id,
  name: row.name,
  sizeBytes: row.size,
  mediaType: row.mimeType,
  url: row.blobUrl,
  createdAt: row.createdAt.toISOString(),
});
