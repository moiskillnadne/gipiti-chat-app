import {
  decodeTextFile,
  isTextAttachmentTruncated,
} from "@/lib/ai/text-attachments";
import type { Upload } from "@/server/db/schema";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";
import {
  headBlobByPathname,
  putBlob,
  type StoredBlob,
} from "@/server/integrations/blob/store";
import {
  AttachmentFetchError,
  fetchAttachmentBytes,
} from "@/server/modules/uploads/attachment-fetch-policy";
import { getUploadOfUser } from "@/server/modules/uploads/queries/get-upload-of-user";
import {
  markUploadBytesMissing,
  markUploadReadyIfPending,
  markUploadRejectedIfPending,
} from "@/server/modules/uploads/queries/update-upload-outcome";
import { buildNormalisedPathname } from "@/server/modules/uploads/upload-pathname";
import { shouldNormaliseText } from "@/server/modules/uploads/upload-policy";
import { UPLOAD_COMPLETION_WINDOW_MS } from "@/server/modules/uploads/upload-windows";

export type UploadRejectionReason =
  | "file_too_large"
  | "unsupported_type"
  | "empty_file";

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
  /** No such upload, another user's, or too old to be completed. */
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

/** What a row that is no longer `pending` answers. */
const answerFromRow = (row: Upload): CompleteUploadResult => {
  if (row.status === "ready") {
    return { status: "ready", upload: toReadyUpload(row) };
  }

  return {
    status: "rejected",
    reason: (row.rejectionReason ??
      "unsupported_type") as UploadRejectionReason,
    maxSizeBytes: row.maxSizeBytes,
  };
};

/** After a lost race: the row as it is now, or `not_found` when it is gone. */
const answerAfterLostRace = async ({
  userId,
  uploadId,
}: {
  userId: string;
  uploadId: string;
}): Promise<CompleteUploadResult> => {
  const row = await getUploadOfUser({ uploadId, userId });

  return !row || row.status === "pending"
    ? { status: "not_found" }
    : answerFromRow(row);
};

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
  if (blob.sizeBytes === 0) {
    return "empty_file";
  }

  return blob.contentType.split(";")[0] === row.declaredMediaType
    ? null
    : "unsupported_type";
};

type FinalBlob = { url: string; sizeBytes: number; isTruncated: boolean };

/**
 * Writes the UTF-8 copy under a new pathname (the store's URLs are cached for
 * a year, so the old one cannot change). The original is NOT deleted: while it
 * exists the store refuses a second `PUT` to its pathname, and the client's
 * token may still be valid. A refused write means the copy may already be
 * there (another call, or an earlier one that died): `head` finds it, and
 * without it the failure is the caller's to report.
 */
const writeNormalisedCopy = async ({
  row,
  encoded,
}: {
  row: Upload;
  encoded: Buffer;
}): Promise<{ url: string; sizeBytes: number }> => {
  const pathname = buildNormalisedPathname(row.pathname);

  try {
    const written = await putBlob({
      pathname,
      body: encoded,
      contentType: row.declaredMediaType,
    });

    return { url: written.url, sizeBytes: encoded.byteLength };
  } catch (error) {
    const existing = await headBlobByPathname(pathname);
    if (!existing) {
      throw error;
    }

    return { url: existing.url, sizeBytes: existing.sizeBytes };
  }
};

/**
 * A chat text file is read as UTF-8 for every reader: a Windows-1251 table is
 * re-encoded, a BOM dropped. A file that already is plain UTF-8 stays as it is.
 */
const normaliseText = async (
  row: Upload,
  blob: StoredBlob
): Promise<FinalBlob> => {
  const bytes = await fetchAttachmentBytes(blob.url, {
    maxBytes: blob.sizeBytes,
  });
  const text = decodeTextFile(bytes);
  const isTruncated = isTextAttachmentTruncated(text);
  const encoded = Buffer.from(text, "utf8");

  if (Buffer.from(bytes).equals(encoded)) {
    return { url: blob.url, sizeBytes: blob.sizeBytes, isTruncated };
  }

  const copy = await writeNormalisedCopy({ row, encoded });

  return { ...copy, isTruncated };
};

/**
 * Marks the row `rejected`. The blob is NOT deleted here: that would reopen
 * its pathname while the client's token may still be valid, and a second
 * `PUT` would succeed (with interleaved calls a `ready` row could then lose
 * its blob). The cron deletes the blob with the row a day later. The store
 * already enforces the size and type, so in practice only an empty file gets
 * here.
 */
const rejectUpload = async (
  row: Upload,
  reason: UploadRejectionReason
): Promise<CompleteUploadResult> => {
  const rejected = await markUploadRejectedIfPending({
    uploadId: row.id,
    userId: row.userId,
    reason,
  });

  return rejected
    ? answerFromRow(rejected)
    : await answerAfterLostRace({ userId: row.userId, uploadId: row.id });
};

const finishPendingUpload = async (
  row: Upload
): Promise<CompleteUploadResult> => {
  const blob = await headBlobByPathname(row.pathname);
  if (!blob) {
    await markUploadBytesMissing({ uploadId: row.id, userId: row.userId });

    return { status: "bytes_not_there" };
  }

  const violation = findViolation(row, blob);
  if (violation) {
    return await rejectUpload(row, violation);
  }

  const final: FinalBlob = shouldNormaliseText(
    row.purpose,
    row.declaredMediaType
  )
    ? await normaliseText(row, blob)
    : { url: blob.url, sizeBytes: blob.sizeBytes, isTruncated: false };
  const ready = await markUploadReadyIfPending({
    uploadId: row.id,
    userId: row.userId,
    values: { ...final, name: row.filename, mediaType: row.declaredMediaType },
  });

  return ready
    ? { status: "ready", upload: toReadyUpload(ready) }
    : await answerAfterLostRace({ userId: row.userId, uploadId: row.id });
};

/**
 * Looks at the stored blob of an upload and makes it `ready` or `rejected`.
 *
 * No transaction and no lock: a pooled connection is never held across a
 * store call. Every store step is idempotent (the same blob facts, the same
 * copy bytes), and the outcome is one conditional `UPDATE … WHERE
 * status = 'pending'`, so two calls at once end with one `ready` row and the
 * same answer; the call that lost re-reads the row.
 *
 * Idempotent for the client: a `ready` row answers from the row, a
 * `rejected` one refuses again. The token's expiry plays no part, but the
 * completion window does: a `pending` upload older than
 * `UPLOAD_COMPLETION_WINDOW_MS` is `not_found`, because the cron deletes it
 * soon after. A store failure writes nothing and leaves the row `pending`.
 * An absent blob also leaves it `pending` but records `bytes_missing_at`, so
 * the upload stops counting toward the pending cap; a later call can still
 * make it `ready`.
 *
 * Worst case: head 5 s + download 15 s + put 20 s + a fallback head 5 s
 * = 45 s, under the route's 60 s.
 */
export const completeUpload = async ({
  userId,
  uploadId,
}: {
  userId: string;
  uploadId: string;
}): Promise<CompleteUploadResult> => {
  const row = await getUploadOfUser({ uploadId, userId });
  if (!row) {
    return { status: "not_found" };
  }
  if (row.status !== "pending") {
    return answerFromRow(row);
  }
  if (Date.now() - row.createdAt.getTime() > UPLOAD_COMPLETION_WINDOW_MS) {
    return { status: "not_found" };
  }

  try {
    return await finishPendingUpload(row);
  } catch (error) {
    if (
      !(
        error instanceof BlobStoreError || error instanceof AttachmentFetchError
      )
    ) {
      throw error;
    }
    console.error(`[uploads] completing ${uploadId} failed:`, error);

    return { status: "store_unavailable" };
  }
};
