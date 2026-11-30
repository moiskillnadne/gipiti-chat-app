import { and, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type Upload, upload } from "@/server/db/schema";

/**
 * The upload, only when it belongs to the user: a missing upload and another
 * user's upload are both `null`. With `shouldLock` the row is locked until
 * the transaction ends, so two callers never work on it at once.
 */
export const getUploadOfUser = async (
  {
    uploadId,
    userId,
    shouldLock = false,
  }: { uploadId: string; userId: string; shouldLock?: boolean },
  executor: DatabaseExecutor = db
): Promise<Upload | null> => {
  const query = executor
    .select()
    .from(upload)
    .where(and(eq(upload.id, uploadId), eq(upload.userId, userId)))
    .limit(1);
  const [row] = shouldLock ? await query.for("update") : await query;

  return row ?? null;
};
