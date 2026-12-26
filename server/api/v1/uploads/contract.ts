import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  forbiddenError,
  notFoundError,
  unauthorizedError,
  upstreamError,
} from "@/server/api/_kit/common-errors";
import {
  completeUploadOutputSchema,
  startUploadInputSchema,
  startUploadOutputSchema,
  uploadIdInputSchema,
} from "@/server/api/v1/_schemas/upload";
import {
  uploadConflictWithReason,
  uploadEmptyFileWithReason,
  uploadTooLargeWithData,
  uploadTooManyRequestsWithReason,
  uploadUnsupportedTypeWithData,
} from "@/server/api/v1/_schemas/upload-errors";

const UPLOADS_TAGS = ["uploads"];

export const uploadsContract = {
  start: oc
    .errors({
      ...unauthorizedError,
      ...forbiddenError,
      ...uploadEmptyFileWithReason,
      ...uploadTooLargeWithData,
      ...uploadUnsupportedTypeWithData,
      ...uploadTooManyRequestsWithReason,
    })
    .route({
      method: "POST",
      path: "/uploads",
      spec: callerAccess("required"),
      successStatus: 201,
      summary: "Start a file upload",
      description: [
        "Checks the file against what the purpose accepts and answers with the request to make: send the file's bytes as the body of `upload.method` to `upload.url` with `upload.headers`, unchanged, before `expiresAt` (15 minutes). The file goes to the file store, not through this API. When the answer has `upload.fallbackUrl`, a `PUT` that failed on `upload.url` may be sent again, the last time to `fallbackUrl`, before `expiresAt`. Then call `POST /uploads/{uploadId}/complete`.",
        "",
        "400 `empty_file` for `sizeBytes: 0`, 413 `file_too_large` (with `data.maxSizeBytes`), 415 `unsupported_type`, 429 `rate_limited` after 60 starts in 10 minutes (wait a little), 429 `too_many_pending` while 20 uploads of the caller still wait for their bytes (call `complete` for each, also after a `PUT` that failed, or wait: an upload stops counting once `complete` has answered it with the file, 400, 413, 415 or 409 `upload_not_found` (not after a 502), and 45 minutes after it was started in any case). Needs an access token or a browser session.",
      ].join("\n"),
      tags: UPLOADS_TAGS,
    })
    .input(startUploadInputSchema)
    .output(startUploadOutputSchema),

  complete: oc
    .errors({
      ...unauthorizedError,
      ...forbiddenError,
      ...notFoundError,
      ...uploadEmptyFileWithReason,
      ...uploadConflictWithReason,
      ...uploadTooLargeWithData,
      ...uploadUnsupportedTypeWithData,
      ...upstreamError,
    })
    .route({
      method: "POST",
      path: "/uploads/{uploadId}/complete",
      spec: callerAccess("required"),
      summary: "Finish a file upload",
      description: [
        "Looks at the file in the store and answers with its final `url`, name, type and size. A text file attached to a chat is stored as UTF-8, so the size and the `url` may differ from what was sent. Call it again for the same upload and it answers the same; call it after a failed or lost request, even when the 15 minutes have passed, as long as the file is in the store and the upload is less than 45 minutes old.",
        "",
        "404 for an unknown upload, which is also the answer for one of another account, and for one made more than 45 minutes ago that was never completed. 409 `upload_not_found` when the file is not in the store (yet): such an upload no longer counts toward the limit on waiting uploads, and can still be completed if the file arrives. 400 `empty_file`, 413 and 415 when the stored file breaks the rules: the upload is rejected, every later call answers the same refusal, and the stored file is removed later by the cleanup (a day after, with the upload's record). 502 when the file store failed; nothing changed, try again.",
      ].join("\n"),
      tags: UPLOADS_TAGS,
    })
    .input(uploadIdInputSchema)
    .output(completeUploadOutputSchema),
};
