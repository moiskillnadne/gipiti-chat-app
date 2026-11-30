import { and, eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { type ProjectFile, projectFile, upload } from "@/server/db/schema";

export const getProjectFileByUploadId = async (
  { uploadId }: { uploadId: string },
  executor: DatabaseExecutor
): Promise<ProjectFile | null> => {
  const [row] = await executor
    .select()
    .from(projectFile)
    .where(eq(projectFile.uploadId, uploadId))
    .limit(1);

  return row ?? null;
};

export type ProjectFileFromUploadValues = {
  projectId: string;
  userId: string;
  uploadId: string;
  name: string;
  size: number;
  mimeType: string;
  blobUrl: string;
  pathname: string;
};

export const insertProjectFileFromUpload = async (
  values: ProjectFileFromUploadValues,
  executor: DatabaseExecutor
): Promise<ProjectFile> => {
  const [created] = await executor
    .insert(projectFile)
    .values(values)
    .returning();

  return created;
};

/** The file, only when it is the user's and in that project. */
export const getProjectFileOfProject = async (
  {
    fileId,
    projectId,
    userId,
  }: { fileId: string; projectId: string; userId: string },
  executor: DatabaseExecutor
): Promise<ProjectFile | null> => {
  const [row] = await executor
    .select()
    .from(projectFile)
    .where(
      and(
        eq(projectFile.id, fileId),
        eq(projectFile.projectId, projectId),
        eq(projectFile.userId, userId)
      )
    )
    .limit(1);

  return row ?? null;
};

/** Deletes the file row, and the upload row it came from (a replay then finds none). */
export const deleteProjectFileWithUpload = async (
  file: ProjectFile,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.delete(projectFile).where(eq(projectFile.id, file.id));
  if (file.uploadId) {
    await executor.delete(upload).where(eq(upload.id, file.uploadId));
  }
};
