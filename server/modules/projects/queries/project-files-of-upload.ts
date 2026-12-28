import { and, count, eq, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import {
  type ProjectFile,
  type ProjectFileTextStatus,
  projectFile,
  projectFileText,
  upload,
} from "@/server/db/schema";
import { readTextStatus } from "@/server/modules/projects/queries/project-file-texts";
import {
  queueBlobDeletions,
  queueWithoutBlocking,
} from "@/server/modules/uploads/queries/blob-deletions";

/** A file and, when an attempt to read it was made, what came of it. */
export type ProjectFileWithReading = ProjectFile & {
  textStatus?: ProjectFileTextStatus | null;
  charCount?: number | null;
};

export const getProjectFileByUploadId = async (
  { uploadId }: { uploadId: string },
  executor: DatabaseExecutor
): Promise<ProjectFileWithReading | null> => {
  const [row] = await executor
    .select({
      file: projectFile,
      textStatus: readTextStatus,
      charCount: projectFileText.charCount,
    })
    .from(projectFile)
    .leftJoin(projectFileText, eq(projectFileText.fileId, projectFile.id))
    .where(eq(projectFile.uploadId, uploadId))
    .limit(1);

  return row
    ? { ...row.file, textStatus: row.textStatus, charCount: row.charCount }
    : null;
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

/**
 * How many files the project has, exact until the transaction ends: an
 * advisory lock makes parallel attaches to one project count one by one.
 */
export const lockAndCountProjectFiles = async (
  { projectId }: { projectId: string },
  executor: DatabaseExecutor
): Promise<number> => {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`project-files:${projectId}`}, 0))`
  );
  const [row] = await executor
    .select({ fileCount: count() })
    .from(projectFile)
    .where(eq(projectFile.projectId, projectId));

  return row.fileCount;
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

/**
 * Deletes the file row, and the upload row it came from (a replay then finds
 * none), and queues the blob for deletion.
 */
export const deleteProjectFileWithUpload = async (
  file: ProjectFile,
  executor: DatabaseExecutor
): Promise<void> => {
  await queueWithoutBlocking(executor, (savepoint) =>
    queueBlobDeletions(
      [{ userId: file.userId, url: file.blobUrl, isProjectFile: true }],
      savepoint
    )
  );
  await executor.delete(projectFile).where(eq(projectFile.id, file.id));
  if (file.uploadId) {
    await executor.delete(upload).where(eq(upload.id, file.uploadId));
  }
};
