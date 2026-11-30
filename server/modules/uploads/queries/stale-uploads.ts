import { and, eq, inArray, lt } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { type Upload, upload } from "@/server/db/schema";

const UNFINISHED_STATUSES = ["pending", "rejected"] as const;

/**
 * Ids of uploads that never became a file and were made before `cutoff`.
 * A `ready` upload is never listed: a chat message or a project file may
 * point at its blob.
 */
export const listStaleUploadIds = async (
  { cutoff, limit }: { cutoff: Date; limit: number },
  executor: DatabaseExecutor
): Promise<string[]> => {
  const rows = await executor
    .select({ id: upload.id })
    .from(upload)
    .where(
      and(
        inArray(upload.status, [...UNFINISHED_STATUSES]),
        lt(upload.createdAt, cutoff)
      )
    )
    .orderBy(upload.createdAt)
    .limit(limit);

  return rows.map(({ id }) => id);
};

/**
 * Locks one stale upload for deletion. `SKIP LOCKED`: a row somebody else is
 * working on (a late `complete`) is left for the next run. The conditions are
 * checked again under the lock, so a row that became `ready` meanwhile is
 * not returned.
 */
export const lockStaleUpload = async (
  { uploadId, cutoff }: { uploadId: string; cutoff: Date },
  executor: DatabaseExecutor
): Promise<Upload | null> => {
  const [row] = await executor
    .select()
    .from(upload)
    .where(
      and(
        eq(upload.id, uploadId),
        inArray(upload.status, [...UNFINISHED_STATUSES]),
        lt(upload.createdAt, cutoff)
      )
    )
    .limit(1)
    .for("update", { skipLocked: true });

  return row ?? null;
};

export const deleteUploadRow = async (
  { uploadId }: { uploadId: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.delete(upload).where(eq(upload.id, uploadId));
};
