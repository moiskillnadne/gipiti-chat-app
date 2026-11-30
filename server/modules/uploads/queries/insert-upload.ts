import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type Upload, type UploadPurpose, upload } from "@/server/db/schema";

export type NewUploadValues = {
  id: string;
  userId: string;
  purpose: UploadPurpose;
  pathname: string;
  filename: string;
  declaredMediaType: string;
  declaredSizeBytes: number;
  maxSizeBytes: number;
  expiresAt: Date;
};

/** The new row is `pending`, which is the column's default. */
export const insertUpload = async (
  values: NewUploadValues,
  executor: DatabaseExecutor = db
): Promise<Upload> => {
  const [created] = await executor.insert(upload).values(values).returning();

  return created;
};
