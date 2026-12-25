import { db } from "@/server/db/connection";
import { isForeignKeyViolation } from "@/server/db/foreign-key-violation";
import { MAX_PROJECT_FILES } from "@/server/modules/projects/file-text/file-text-limits";
import { getProjectOwnedByUser } from "@/server/modules/projects/queries/get-project-owned-by-user";
import {
  getProjectFileByUploadId,
  insertProjectFileFromUpload,
  lockAndCountProjectFiles,
  type ProjectFileWithReading,
} from "@/server/modules/projects/queries/project-files-of-upload";
import type { UploadRejectionReason } from "@/server/modules/uploads/complete-upload";
import { getUploadOfUser } from "@/server/modules/uploads/queries/get-upload-of-user";
import { markUploadAttached } from "@/server/modules/uploads/queries/update-upload-outcome";

export type AttachUploadResult =
  | { status: "attached"; file: ProjectFileWithReading }
  /** The project has the most files it may have. */
  | { status: "file_limit_reached"; limit: number }
  | { status: "project_not_found" }
  /**
   * The upload is unknown, another user's, for another purpose, not `ready`
   * yet, or already a file of another project.
   */
  | { status: "upload_unavailable" }
  | {
      status: "upload_rejected";
      reason: UploadRejectionReason;
      maxSizeBytes: number;
    };

/**
 * Makes a project file from a ready upload of the caller's. A replay (the
 * same upload and the same project) returns the file that already exists.
 * The upload row is locked, so two calls at once make one file, and
 * `Upload.attachedAt` is set in the transaction that inserts the file.
 */
type AttachInput = { userId: string; projectId: string; uploadId: string };

const attachInTransaction = async ({
  userId,
  projectId,
  uploadId,
}: AttachInput): Promise<AttachUploadResult> =>
  await db.transaction(async (tx): Promise<AttachUploadResult> => {
    const project = await getProjectOwnedByUser({ projectId, userId }, tx);
    if (!project) {
      return { status: "project_not_found" };
    }

    const uploadRow = await getUploadOfUser(
      { uploadId, userId, shouldLock: true },
      tx
    );
    if (!uploadRow || uploadRow.purpose !== "project_file") {
      return { status: "upload_unavailable" };
    }
    if (uploadRow.status === "rejected") {
      return {
        status: "upload_rejected",
        reason: (uploadRow.rejectionReason ??
          "unsupported_type") as UploadRejectionReason,
        maxSizeBytes: uploadRow.maxSizeBytes,
      };
    }
    if (uploadRow.status !== "ready" || !uploadRow.url) {
      return { status: "upload_unavailable" };
    }

    // A replay finds its file. An upload that was attached once and whose
    // file is gone (deleted through a legacy route, or with its project)
    // makes no second file: its blob is probably deleted too.
    const existing = await getProjectFileByUploadId({ uploadId }, tx);
    if (existing) {
      return existing.projectId === projectId
        ? { status: "attached", file: existing }
        : { status: "upload_unavailable" };
    }
    if (uploadRow.attachedAt) {
      return { status: "upload_unavailable" };
    }

    const fileCount = await lockAndCountProjectFiles({ projectId }, tx);
    if (fileCount >= MAX_PROJECT_FILES) {
      return { status: "file_limit_reached", limit: MAX_PROJECT_FILES };
    }

    const file = await insertProjectFileFromUpload(
      {
        projectId,
        userId,
        uploadId,
        name: uploadRow.name ?? uploadRow.filename,
        size: uploadRow.sizeBytes ?? 0,
        mimeType: uploadRow.mediaType ?? uploadRow.declaredMediaType,
        blobUrl: uploadRow.url,
        pathname: uploadRow.pathname,
      },
      tx
    );

    await markUploadAttached({ uploadId }, tx);

    return { status: "attached", file };
  });

/**
 * A project deleted after it was read makes the file's foreign key refuse the
 * row (SQLSTATE 23503); for the caller that is a project that is not there.
 */
export const attachUploadToProject = async (
  input: AttachInput
): Promise<AttachUploadResult> => {
  try {
    return await attachInTransaction(input);
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return { status: "project_not_found" };
    }
    throw error;
  }
};
