import { db } from "@/server/db/connection";
import { deleteBlobsByPrefix } from "@/server/integrations/blob/store";
import {
  deleteUploadRow,
  listStaleUploadIds,
  lockStaleUpload,
  type StaleUploadCutoffs,
} from "@/server/modules/uploads/queries/stale-uploads";
import { buildUploadFolder } from "@/server/modules/uploads/upload-pathname";
import {
  STALE_PENDING_UPLOAD_AGE_MS,
  STALE_REJECTED_UPLOAD_AGE_MS,
} from "@/server/modules/uploads/upload-windows";

const CLEANUP_BATCH_SIZE = 200;

/**
 * The cron has 60 seconds. Batches are taken until about this much time has
 * passed (a row that has started still finishes: one row takes at most the
 * 10 s of two store calls).
 */
export const CLEANUP_TIME_BUDGET_MS = 30_000;

export type CleanupStaleUploadsResult = {
  deleted: number;
  /** Rows left for the next run: locked by someone, or the store failed. */
  skipped: number;
};

/** One row under its own lock and transaction; true when it was deleted. */
const deleteStaleUpload = async (
  uploadId: string,
  cutoffs: StaleUploadCutoffs
): Promise<boolean> =>
  await db.transaction(async (tx) => {
    const row = await lockStaleUpload({ uploadId, cutoffs }, tx);
    if (!row) {
      return false;
    }
    await deleteBlobsByPrefix(
      buildUploadFolder({ userId: row.userId, uploadId: row.id })
    );
    await deleteUploadRow({ uploadId }, tx);

    return true;
  });

/**
 * Deletes unfinished uploads with their blobs: `pending` ones an hour after
 * they were made (the token lives 15 minutes, `complete` accepts them for 45),
 * `rejected` ones after a day. A `ready` upload is never touched. Takes
 * batches of 200 until the time budget is spent or nothing is left; a batch
 * that deleted nothing (the store is down) ends the run.
 */
export const cleanupStaleUploads = async (
  now: Date
): Promise<CleanupStaleUploadsResult> => {
  const startedAt = Date.now();
  const cutoffs: StaleUploadCutoffs = {
    pendingBefore: new Date(now.getTime() - STALE_PENDING_UPLOAD_AGE_MS),
    rejectedBefore: new Date(now.getTime() - STALE_REJECTED_UPLOAD_AGE_MS),
  };
  const result: CleanupStaleUploadsResult = { deleted: 0, skipped: 0 };

  while (Date.now() - startedAt < CLEANUP_TIME_BUDGET_MS) {
    const staleIds = await listStaleUploadIds(
      { cutoffs, limit: CLEANUP_BATCH_SIZE },
      db
    );
    if (staleIds.length === 0) {
      break;
    }

    let deletedInBatch = 0;
    for (const uploadId of staleIds) {
      if (Date.now() - startedAt >= CLEANUP_TIME_BUDGET_MS) {
        break;
      }
      try {
        const isDeleted = await deleteStaleUpload(uploadId, cutoffs);
        result[isDeleted ? "deleted" : "skipped"] += 1;
        deletedInBatch += isDeleted ? 1 : 0;
      } catch (error) {
        console.error(
          `[uploads] stale upload ${uploadId} was not deleted:`,
          error
        );
        result.skipped += 1;
      }
    }

    if (deletedInBatch === 0) {
      break;
    }
  }

  return result;
};
