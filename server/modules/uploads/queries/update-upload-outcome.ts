import { and, eq, isNull } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type Upload, upload } from "@/server/db/schema";

export type ReadyUploadValues = {
  url: string;
  name: string;
  mediaType: string;
  sizeBytes: number;
  isTruncated: boolean;
};

type UploadOwner = { uploadId: string; userId: string };

/**
 * Makes a `pending` upload `ready`. One conditional statement, no lock held:
 * null means the row was no longer `pending` (another call finished first, or
 * the row is gone), and the caller answers from the row as it is now.
 */
export const markUploadReadyIfPending = async (
  { uploadId, userId, values }: UploadOwner & { values: ReadyUploadValues },
  executor: DatabaseExecutor = db
): Promise<Upload | null> => {
  const [updated] = await executor
    .update(upload)
    .set({ ...values, status: "ready", updatedAt: new Date() })
    .where(
      and(
        eq(upload.id, uploadId),
        eq(upload.userId, userId),
        eq(upload.status, "pending")
      )
    )
    .returning();

  return updated ?? null;
};

/** The same, for a refusal; null when the row was no longer `pending`. */
export const markUploadRejectedIfPending = async (
  { uploadId, userId, reason }: UploadOwner & { reason: string },
  executor: DatabaseExecutor = db
): Promise<Upload | null> => {
  const [updated] = await executor
    .update(upload)
    .set({ status: "rejected", rejectionReason: reason, updatedAt: new Date() })
    .where(
      and(
        eq(upload.id, uploadId),
        eq(upload.userId, userId),
        eq(upload.status, "pending")
      )
    )
    .returning();

  return updated ?? null;
};

/**
 * Records that a `complete` found no blob: the upload stops counting toward the
 * pending cap. The row stays `pending`, so a late file can still be completed.
 * Only the first such call writes (`bytes_missing_at IS NULL`).
 */
export const markUploadBytesMissing = async (
  { uploadId, userId }: UploadOwner,
  executor: DatabaseExecutor = db
): Promise<void> => {
  const now = new Date();

  await executor
    .update(upload)
    .set({ bytesMissingAt: now, updatedAt: now })
    .where(
      and(
        eq(upload.id, uploadId),
        eq(upload.userId, userId),
        eq(upload.status, "pending"),
        isNull(upload.bytesMissingAt)
      )
    );
};

/** Records that the upload became a project file (same transaction as the file). */
export const markUploadAttached = async (
  { uploadId }: { uploadId: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .update(upload)
    .set({ attachedAt: new Date(), updatedAt: new Date() })
    .where(eq(upload.id, uploadId));
};
