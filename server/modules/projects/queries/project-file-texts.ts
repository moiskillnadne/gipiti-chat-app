import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import {
  type ProjectFile,
  type ProjectFileTextStatus,
  projectFile,
  projectFileText,
} from "@/server/db/schema";
import {
  EXTRACTION_RETRY_MINUTES,
  EXTRACTION_TIMEOUT_MS,
  FILE_EXCERPT_CHARS,
  MAX_EXTRACTION_ATTEMPTS,
} from "@/server/modules/projects/file-text/file-text-limits";

const isRetryable = sql`${projectFileText.status} IN ('pending', 'failed')`;
const isOld = sql`${projectFileText.extractedAt} < now() - make_interval(mins => ${EXTRACTION_RETRY_MINUTES}::int)`;

const hasAttemptsLeft = sql`${projectFileText.attempts} < ${MAX_EXTRACTION_ATTEMPTS}::int`;

/**
 * The status as everyone reads it: a `pending` row that nothing is working on
 * and that will not be tried again (its process died on the last attempt) is
 * `failed`.
 */
export const readTextStatus = sql<ProjectFileTextStatus | null>`CASE WHEN ${projectFileText.status} = 'pending' AND ${isOld} AND NOT (${hasAttemptsLeft}) THEN 'failed' ELSE ${projectFileText.status} END`;

/**
 * Takes the file for extraction: true for one caller when the file has no row
 * yet, or its last attempt is old and left it `pending` or `failed` and it has
 * attempts left. Every take counts as an attempt. A failed
 * file stays `failed` while it is retried, so what the model is told about it
 * changes only when the retry succeeds.
 */
export const claimFileExtraction = async ({
  fileId,
}: {
  fileId: string;
}): Promise<boolean> => {
  const claimed = await db
    .insert(projectFileText)
    .values({
      fileId,
      status: "pending",
      attempts: 1,
      extractedAt: sql`now()`,
    })
    .onConflictDoUpdate({
      target: projectFileText.fileId,
      set: {
        attempts: sql`${projectFileText.attempts} + 1`,
        extractedAt: sql`now()`,
      },
      setWhere: sql`${isRetryable} AND ${isOld} AND ${hasAttemptsLeft}`,
    })
    .returning({ fileId: projectFileText.fileId });

  return claimed.length > 0;
};

export const saveFileText = async ({
  fileId,
  status,
  text = null,
  isTruncated = false,
}: {
  fileId: string;
  status: ProjectFileTextStatus;
  text?: string | null;
  isTruncated?: boolean;
}): Promise<void> => {
  await db
    .update(projectFileText)
    .set({
      status,
      text,
      charCount: text?.length ?? 0,
      isTruncated,
      extractedAt: sql`now()`,
    })
    .where(eq(projectFileText.fileId, fileId));
};

export type ProjectFileEntry = {
  id: string;
  name: string;
  mimeType: string;
  blobUrl: string;
  /** Null: nobody has tried to read the file. */
  status: ProjectFileTextStatus | null;
  charCount: number;
  isTruncated: boolean;
  excerpt: string;
  /** No row, or an old `pending` or `failed` one with attempts left. */
  isDue: boolean;
  /** The first attempt is under way right now: worth a short wait. */
  isInProgress: boolean;
};

const ownFilesOfProject = (projectId: string, userId: string) =>
  and(eq(projectFile.projectId, projectId), eq(projectFile.userId, userId));

/** The user's files of a project, oldest first, without their texts. */
export const getProjectFileEntries = async ({
  projectId,
  userId,
}: {
  projectId: string;
  userId: string;
}): Promise<ProjectFileEntry[]> =>
  await db
    .select({
      id: projectFile.id,
      name: projectFile.name,
      mimeType: projectFile.mimeType,
      blobUrl: projectFile.blobUrl,
      status: readTextStatus,
      charCount: sql<number>`COALESCE(${projectFileText.charCount}, 0)`,
      isTruncated: sql<boolean>`COALESCE(${projectFileText.isTruncated}, false)`,
      excerpt: sql<string>`COALESCE(left(${projectFileText.text}, ${FILE_EXCERPT_CHARS}::int), '')`,
      isDue: sql<boolean>`${projectFileText.fileId} IS NULL OR (${isRetryable} AND ${isOld} AND ${hasAttemptsLeft})`,
      isInProgress: sql<boolean>`COALESCE(${projectFileText.status} = 'pending' AND ${projectFileText.attempts} = 1 AND ${projectFileText.extractedAt} > now() - make_interval(secs => ${EXTRACTION_TIMEOUT_MS / 1000}::int), false)`,
    })
    .from(projectFile)
    .leftJoin(projectFileText, eq(projectFileText.fileId, projectFile.id))
    .where(ownFilesOfProject(projectId, userId))
    .orderBy(asc(projectFile.createdAt), asc(projectFile.id));

/** The first `maxChars` of the stored texts of these files of the project. */
export const getProjectFileTexts = async ({
  projectId,
  userId,
  fileIds,
  maxChars,
}: {
  projectId: string;
  userId: string;
  fileIds: string[];
  maxChars: number;
}): Promise<Map<string, string>> => {
  if (fileIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      id: projectFile.id,
      text: sql<string>`left(${projectFileText.text}, ${maxChars}::int)`,
    })
    .from(projectFile)
    .innerJoin(projectFileText, eq(projectFileText.fileId, projectFile.id))
    .where(
      and(
        ownFilesOfProject(projectId, userId),
        inArray(projectFile.id, fileIds)
      )
    );

  return new Map(rows.map((row) => [row.id, row.text ?? ""]));
};

export type ProjectFileWithTextStatus = ProjectFile & {
  textStatus: ProjectFileTextStatus | null;
  charCount: number | null;
};

/** The files of a project, newest first, with what is known of their text. */
export const getProjectFilesWithTextStatus = async ({
  projectId,
  userId,
}: {
  projectId: string;
  userId: string;
}): Promise<ProjectFileWithTextStatus[]> => {
  const rows = await db
    .select({
      file: projectFile,
      textStatus: readTextStatus,
      charCount: projectFileText.charCount,
    })
    .from(projectFile)
    .leftJoin(projectFileText, eq(projectFileText.fileId, projectFile.id))
    .where(ownFilesOfProject(projectId, userId))
    .orderBy(sql`${projectFile.createdAt} DESC`);

  return rows.map(({ file, textStatus, charCount }) => ({
    ...file,
    textStatus,
    charCount,
  }));
};
