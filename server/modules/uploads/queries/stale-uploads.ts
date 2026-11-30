import { and, eq, inArray, lt, or } from "drizzle-orm";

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

/**
 * Locks a batch of the oldest stale uploads, at most `limit`, in one
 * statement. `SKIP LOCKED`: a row somebody else is working on is left for the
 * next run. The staleness conditions are part of the same query, so a row
 * that became `ready` meanwhile is not returned.
 */
export const lockStaleUploads = async (
  { cutoffs, limit }: { cutoffs: StaleUploadCutoffs; limit: number },
  executor: DatabaseExecutor
): Promise<Upload[]> =>
  await executor
    .select()
    .from(upload)
    .where(isStale(cutoffs))
    .orderBy(upload.createdAt)
    .limit(limit)
    .for("update", { skipLocked: true });

export const deleteUploadRows = async (
  { uploadIds }: { uploadIds: string[] },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.delete(upload).where(inArray(upload.id, uploadIds));
};
