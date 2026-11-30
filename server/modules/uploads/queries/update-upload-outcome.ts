import { eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { type Upload, upload } from "@/server/db/schema";

export type ReadyUploadValues = {
  url: string;
  name: string;
  mediaType: string;
  sizeBytes: number;
  isTruncated: boolean;
};

export const markUploadReady = async (
  { uploadId, values }: { uploadId: string; values: ReadyUploadValues },
  executor: DatabaseExecutor
): Promise<Upload> => {
  const [updated] = await executor
    .update(upload)
    .set({ ...values, status: "ready", updatedAt: new Date() })
    .where(eq(upload.id, uploadId))
    .returning();

  return updated;
};

export const markUploadRejected = async (
  { uploadId, reason }: { uploadId: string; reason: string },
  executor: DatabaseExecutor
): Promise<Upload> => {
  const [updated] = await executor
    .update(upload)
    .set({ status: "rejected", rejectionReason: reason, updatedAt: new Date() })
    .where(eq(upload.id, uploadId))
    .returning();

  return updated;
};
