import { db } from "@/server/db/connection";
import { deleteBlobsByPrefix } from "@/server/integrations/blob/store";
import {
  deleteUploadRow,
  listStaleUploadIds,
  lockStaleUpload,
} from "@/server/modules/uploads/queries/stale-uploads";
import { buildUploadFolder } from "@/server/modules/uploads/upload-pathname";

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** An upload that is not `ready` a day after it was made never will be. */
export const STALE_UPLOAD_RETENTION_DAYS = 1;

/** One run handles at most this many rows; the next hourly run takes the rest. */
const CLEANUP_BATCH_SIZE = 200;

export type CleanupStaleUploadsResult = {
  deleted: number;
  /** Rows left for the next run: locked by someone, or the store failed. */
  skipped: number;
};

/**
 * Deletes `pending` and `rejected` uploads older than a day together with
 * their blobs. A `ready` upload is never touched. Each row is handled under
 * its own lock and transaction: a blob that is already gone is fine, a store
 * failure is logged and leaves the row for the next run.
 */
export const cleanupStaleUploads = async (
  now: Date
): Promise<CleanupStaleUploadsResult> => {
  const cutoff = new Date(
    now.getTime() - STALE_UPLOAD_RETENTION_DAYS * MILLISECONDS_PER_DAY
  );
  const staleIds = await listStaleUploadIds(
    { cutoff, limit: CLEANUP_BATCH_SIZE },
    db
  );
  const result: CleanupStaleUploadsResult = { deleted: 0, skipped: 0 };

  for (const uploadId of staleIds) {
    try {
      const isDeleted = await db.transaction(async (tx) => {
        const row = await lockStaleUpload({ uploadId, cutoff }, tx);
        if (!row) {
          return false;
        }
        await deleteBlobsByPrefix(
          buildUploadFolder({ userId: row.userId, uploadId: row.id })
        );
        await deleteUploadRow({ uploadId }, tx);

        return true;
      });
      result[isDeleted ? "deleted" : "skipped"] += 1;
    } catch (error) {
      console.error(
        `[uploads] stale upload ${uploadId} was not deleted:`,
        error
      );
      result.skipped += 1;
    }
  }

  return result;
};
