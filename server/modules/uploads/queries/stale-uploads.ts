import { and, eq, lt, or } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { type Upload, upload } from "@/server/db/schema";

/** Where an unfinished upload becomes stale, by status. */
export type StaleUploadCutoffs = {
  /** `pending` uploads made before this are stale. */
  pendingBefore: Date;
  /** `rejected` uploads made before this are stale. */
  rejectedBefore: Date;
};

/**
 * The rows the cron may delete. A `ready` upload is never among them: a chat
 * message or a project file may point at its blob.
 */
const isStale = ({ pendingBefore, rejectedBefore }: StaleUploadCutoffs) =>
  or(
    and(eq(upload.status, "pending"), lt(upload.createdAt, pendingBefore)),
    and(eq(upload.status, "rejected"), lt(upload.createdAt, rejectedBefore))
  );

/** Ids of the oldest stale uploads, at most `limit`. */
export const listStaleUploadIds = async (
  { cutoffs, limit }: { cutoffs: StaleUploadCutoffs; limit: number },
  executor: DatabaseExecutor
): Promise<string[]> => {
  const rows = await executor
    .select({ id: upload.id })
    .from(upload)
    .where(isStale(cutoffs))
    .orderBy(upload.createdAt)
    .limit(limit);

  return rows.map(({ id }) => id);
};

/**
 * Locks one stale upload for deletion. `SKIP LOCKED`: a row somebody else is
 * working on is left for the next run. The conditions are checked again under
 * the lock, so a row that became `ready` meanwhile is not returned.
 */
export const lockStaleUpload = async (
  { uploadId, cutoffs }: { uploadId: string; cutoffs: StaleUploadCutoffs },
  executor: DatabaseExecutor
): Promise<Upload | null> => {
  const [row] = await executor
    .select()
    .from(upload)
    .where(and(eq(upload.id, uploadId), isStale(cutoffs)))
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
