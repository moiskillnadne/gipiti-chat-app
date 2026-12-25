import type { ProjectFileDto } from "@/server/api/v1/_schemas/project-file";
import { DOC_MIME_TYPE } from "@/server/modules/projects/file-text/file-text-limits";

type ProjectFileRow = {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  blobUrl: string;
  createdAt: Date;
  /** Absent or null: nobody has tried to read the file yet. */
  textStatus?: string | null;
  charCount?: number | null;
};

/** The old Word format is never read, so it is not waiting for anything. */
const unreadStatus = (mimeType: string): string =>
  mimeType === DOC_MIME_TYPE ? "unsupported" : "pending";

/** Leaves out the owner, the project and the store's pathname. */
export const toProjectFileDto = (row: ProjectFileRow): ProjectFileDto => ({
  id: row.id,
  name: row.name,
  sizeBytes: row.size,
  mediaType: row.mimeType,
  url: row.blobUrl,
  createdAt: row.createdAt.toISOString(),
  textStatus: row.textStatus ?? unreadStatus(row.mimeType),
  charCount: row.charCount ?? 0,
});
