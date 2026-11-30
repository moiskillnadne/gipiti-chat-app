import { db } from "@/server/db/connection";
import type { Upload } from "@/server/db/schema";
import { buildPublicBlobUrl } from "@/server/integrations/blob/blob-config";
import { deleteBlobsByUrls } from "@/server/integrations/blob/store";
import {
  deleteUploadRows,
  lockStaleUploads,
  type StaleUploadCutoffs,
} from "@/server/modules/uploads/queries/stale-uploads";
import { buildNormalisedPathname } from "@/server/modules/uploads/upload-pathname";
import {
  STALE_PENDING_UPLOAD_AGE_MS,
  STALE_REJECTED_UPLOAD_AGE_MS,
} from "@/server/modules/uploads/upload-windows";

const CLEANUP_BATCH_SIZE = 200;

/**
 * No new batch is started after this much time has passed. A batch in flight
 * still finishes: it locks up to 200 rows and deletes up to 400 URLs in
 * chunks of 100, each chunk one store call of at most 10 s, so one batch can
 * take about 40 s on top of the budget in the worst case. The cron route sets
 * no `maxDuration` of its own, so this is not claimed to fit any limit; the
 * next hourly run takes what is left.
 */
export const CLEANUP_TIME_BUDGET_MS = 30_000;

export type CleanupStaleUploadsResult = {
  deleted: number;
  /** Rows of a batch that failed and was rolled back, left for the next run. */
  skipped: number;
};

/**
 * The only blobs an upload can have: the signed pathname, and the UTF-8 copy
 * of a chat text file under `normalized/`.
 */
const knownBlobUrls = (row: Upload): string[] => [
  buildPublicBlobUrl(row.pathname),
  buildPublicBlobUrl(buildNormalisedPathname(row.pathname)),
];

/**
 * One batch in one transaction: lock the stale rows, delete their blobs, then
 * the rows. Any failure rolls the whole batch back. Returns the batch size.
 */
const deleteStaleBatch = async (
  cutoffs: StaleUploadCutoffs,
  onLocked: (batchSize: number) => void
): Promise<number> =>
  await db.transaction(async (tx) => {
    const rows = await lockStaleUploads(
      { cutoffs, limit: CLEANUP_BATCH_SIZE },
      tx
    );
    onLocked(rows.length);
    if (rows.length === 0) {
      return 0;
    }

    await deleteBlobsByUrls(rows.flatMap(knownBlobUrls));
    await deleteUploadRows({ uploadIds: rows.map(({ id }) => id) }, tx);

    return rows.length;
  });

/**
 * Deletes unfinished uploads with their blobs: `pending` ones an hour after
 * they were made (the token lives 15 minutes, `complete` accepts them for 45),
 * `rejected` ones after a day (their blob is kept until then). A `ready`
 * upload is never touched. Takes batches until the time budget is spent or a
 * batch is empty; a store failure rolls its batch back, is logged and ends
 * the run.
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
    let lockedCount = 0;
    try {
      const deletedInBatch = await deleteStaleBatch(cutoffs, (batchSize) => {
        lockedCount = batchSize;
      });
      if (deletedInBatch === 0) {
        break;
      }
      result.deleted += deletedInBatch;
    } catch (error) {
      console.error(
        "[uploads] a batch of stale uploads was not deleted:",
        error
      );
      result.skipped += lockedCount;
      break;
    }
  }

  return result;
};
