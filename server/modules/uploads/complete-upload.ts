import {
  decodeTextFile,
  isTextAttachmentTruncated,
} from "@/lib/ai/text-attachments";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import type { Upload } from "@/server/db/schema";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";
import {
  deleteBlobByUrl,
  deleteBlobsByPrefix,
  findBlobByPathname,
  putBlob,
  type StoredBlob,
} from "@/server/integrations/blob/store";
import {
  AttachmentFetchError,
  fetchAttachmentBytes,
} from "@/server/modules/uploads/attachment-fetch-policy";
import { getUploadOfUser } from "@/server/modules/uploads/queries/get-upload-of-user";
import {
  markUploadReady,
  markUploadRejected,
} from "@/server/modules/uploads/queries/update-upload-outcome";
import {
  buildNormalisedPathname,
  buildUploadFolder,
} from "@/server/modules/uploads/upload-pathname";
import { shouldNormaliseText } from "@/server/modules/uploads/upload-policy";

export type UploadRejectionReason = "file_too_large" | "unsupported_type";

/** What a client needs to use a finished upload. */
export type ReadyUpload = {
  id: string;
  url: string;
  name: string;
  mediaType: string;
  sizeBytes: number;
  isTruncated: boolean;
};

export type CompleteUploadResult =
  | { status: "ready"; upload: ReadyUpload }
  /** No such upload, or it is another user's: one answer for both. */
  | { status: "not_found" }
  /** The blob is not in the store (yet), or only under another URL. */
  | { status: "bytes_not_there" }
  | { status: "rejected"; reason: UploadRejectionReason; maxSizeBytes: number }
  /** The store failed; nothing was written, so a retry can work. */
  | { status: "store_unavailable" };

export const toReadyUpload = (row: Upload): ReadyUpload => ({
  id: row.id,
  url: row.url ?? "",
  name: row.name ?? row.filename,
  mediaType: row.mediaType ?? row.declaredMediaType,
  sizeBytes: row.sizeBytes ?? 0,
  isTruncated: row.isTruncated,
});

/**
 * Why the stored blob breaks the policy, or null. The store enforced the
 * token's type and size on its side, but it never reads the bytes, so the
 * answer is rechecked from what the store reports.
 */
const findViolation = (
  row: Upload,
  blob: StoredBlob
): UploadRejectionReason | null => {
  if (blob.sizeBytes > row.maxSizeBytes) {
    return "file_too_large";
  }
  const isEmpty = blob.sizeBytes === 0;
  const hasOtherType = blob.contentType.split(";")[0] !== row.declaredMediaType;

  return isEmpty || hasOtherType ? "unsupported_type" : null;
};

type FinalBlob = { url: string; sizeBytes: number; isTruncated: boolean };

/**
 * Writes the UTF-8 copy under a new pathname (the store's URLs are cached for
 * a year, so the old one cannot change). A refused write counts as "another
 * call got there first" when the copy is in the store after all; otherwise the
 * failure is the caller's to report.
 */
const writeNormalisedCopy = async ({
  row,
  original,
  encoded,
}: {
  row: Upload;
  original: StoredBlob;
  encoded: Buffer;
}): Promise<{ url: string; sizeBytes: number }> => {
  const pathname = buildNormalisedPathname(row.pathname);

  try {
    const written = await putBlob({
      pathname,
      body: encoded,
      contentType: row.declaredMediaType,
    });
    await deleteBlobByUrl(original.url);

    return { url: written.url, sizeBytes: encoded.byteLength };
  } catch (error) {
    const existing = await findBlobByPathname(pathname);
    if (!existing) {
      throw error;
    }
    await deleteBlobByUrl(original.url);

    return { url: existing.url, sizeBytes: existing.sizeBytes };
  }
};

/**
 * A chat text file is stored as UTF-8 (a Windows-1251 table is re-encoded,
 * a BOM dropped) so every reader can treat it as plain UTF-8. A blob that is
 * already the normalised copy, or already UTF-8, is left as it is.
 */
const normaliseText = async ({
  row,
  blob,
  isNormalisedCopy,
}: {
  row: Upload;
  blob: StoredBlob;
  isNormalisedCopy: boolean;
}): Promise<FinalBlob> => {
  const bytes = await fetchAttachmentBytes(blob.url, {
    maxBytes: blob.sizeBytes,
  });
  const text = decodeTextFile(bytes);
  const isTruncated = isTextAttachmentTruncated(text);
  const encoded = Buffer.from(text, "utf8");
  const isUnchanged = Buffer.from(bytes).equals(encoded);

  if (isNormalisedCopy || isUnchanged) {
    return { url: blob.url, sizeBytes: blob.sizeBytes, isTruncated };
  }

  const copy = await writeNormalisedCopy({ row, original: blob, encoded });

  return { ...copy, isTruncated };
};

const rejectUpload = async (
  row: Upload,
  reason: UploadRejectionReason,
  executor: DatabaseExecutor
): Promise<CompleteUploadResult> => {
  await deleteBlobsByPrefix(
    buildUploadFolder({ userId: row.userId, uploadId: row.id })
  );
  await markUploadRejected({ uploadId: row.id, reason }, executor);

  return { status: "rejected", reason, maxSizeBytes: row.maxSizeBytes };
};

/**
 * The blob the client sent, or the normalised copy a previous, interrupted
 * call already wrote. The token's expiry plays no part: a client whose
 * answer was lost retries after the token ran out, and the blob is there.
 */
const locateBlob = async (
  row: Upload
): Promise<{ blob: StoredBlob; isNormalisedCopy: boolean } | null> => {
  const original = await findBlobByPathname(row.pathname);
  if (original) {
    return { blob: original, isNormalisedCopy: false };
  }
  if (!shouldNormaliseText(row.purpose, row.declaredMediaType)) {
    return null;
  }
  const copy = await findBlobByPathname(buildNormalisedPathname(row.pathname));

  return copy ? { blob: copy, isNormalisedCopy: true } : null;
};

const finishPendingUpload = async (
  row: Upload,
  executor: DatabaseExecutor
): Promise<CompleteUploadResult> => {
  const located = await locateBlob(row);
  if (!located) {
    return { status: "bytes_not_there" };
  }

  const violation = findViolation(row, located.blob);
  if (violation) {
    return await rejectUpload(row, violation, executor);
  }

  const final: FinalBlob = shouldNormaliseText(
    row.purpose,
    row.declaredMediaType
  )
    ? await normaliseText({ row, ...located })
    : {
        url: located.blob.url,
        sizeBytes: located.blob.sizeBytes,
        isTruncated: false,
      };
  const ready = await markUploadReady(
    {
      uploadId: row.id,
      values: {
        ...final,
        name: row.filename,
        mediaType: row.declaredMediaType,
      },
    },
    executor
  );

  return { status: "ready", upload: toReadyUpload(ready) };
};

/**
 * Looks at the stored blob of an upload and makes it `ready` or `rejected`.
 *
 * Idempotent: a `ready` row answers from the row, a `rejected` one refuses
 * again. The row is locked for the whole call, so two calls at once make one
 * stored copy and one `ready` row, and the second answers from it. A store
 * failure writes nothing and leaves the row `pending`.
 */
export const completeUpload = async ({
  userId,
  uploadId,
}: {
  userId: string;
  uploadId: string;
}): Promise<CompleteUploadResult> =>
  await db.transaction(async (tx): Promise<CompleteUploadResult> => {
    const row = await getUploadOfUser(
      { uploadId, userId, shouldLock: true },
      tx
    );
    if (!row) {
      return { status: "not_found" };
    }
    if (row.status === "ready") {
      return { status: "ready", upload: toReadyUpload(row) };
    }
    if (row.status === "rejected") {
      return {
        status: "rejected",
        reason: (row.rejectionReason ??
          "unsupported_type") as UploadRejectionReason,
        maxSizeBytes: row.maxSizeBytes,
      };
    }

    try {
      return await finishPendingUpload(row, tx);
    } catch (error) {
      if (
        !(
          error instanceof BlobStoreError ||
          error instanceof AttachmentFetchError
        )
      ) {
        throw error;
      }
      console.error(`[uploads] completing ${uploadId} failed:`, error);

      return { status: "store_unavailable" };
    }
  });
