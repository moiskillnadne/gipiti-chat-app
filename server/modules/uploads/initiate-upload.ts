import { randomUUID } from "node:crypto";

import type { UploadPurpose } from "@/server/db/schema";
import {
  checkUploadStartRateLimit,
  getRateLimitResetSeconds,
} from "@/server/http/rate-limit";
import { getUploadFrontUrl } from "@/server/integrations/blob/blob-config";
import {
  type ClientUploadRequest,
  signClientUpload,
} from "@/server/integrations/blob/client-upload";
import { describeRefusedFile } from "@/server/modules/uploads/describe-refused-file";
import { countPendingUploadsOfUser } from "@/server/modules/uploads/queries/count-pending-uploads";
import { insertUpload } from "@/server/modules/uploads/queries/insert-upload";
import { buildUploadPathname } from "@/server/modules/uploads/upload-pathname";
import {
  extensionForMediaType,
  MAX_UPLOAD_BYTES,
  resolveUploadMediaType,
} from "@/server/modules/uploads/upload-policy";

import {
  MAX_PENDING_UPLOADS_PER_USER,
  UPLOAD_COMPLETION_WINDOW_MS,
  UPLOAD_TOKEN_LIFETIME_MS,
} from "@/server/modules/uploads/upload-windows";

export type InitiateUploadInput = {
  userId: string;
  purpose: UploadPurpose;
  filename: string;
  sizeBytes: number;
  mediaType?: string;
  /**
   * The request came through our proxy, so the bytes go to its upload front
   * (when `BLOB_UPLOAD_FRONT_URL` is set) instead of the store's host.
   */
  isBehindUploadFront: boolean;
};

export type InitiateUploadResult =
  | {
      status: "started";
      uploadId: string;
      mediaType: string;
      maxSizeBytes: number;
      expiresAt: Date;
      request: ClientUploadRequest;
    }
  | { status: "empty_file" }
  | { status: "file_too_large"; maxSizeBytes: number }
  | { status: "unsupported_type" }
  | { status: "rate_limited"; retryAfterSeconds: number }
  /** The user already has the most uploads waiting for their bytes. */
  | { status: "too_many_pending" };

/**
 * Starts an upload: checks the file against the purpose's policy, records a
 * `pending` row and signs the request the client sends the bytes with. A
 * refusal is a result, never a throw. An empty file is refused first, then the
 * size before the type, as in the legacy routes. A user with
 * `MAX_PENDING_UPLOADS_PER_USER` uploads still waiting is refused too (the
 * count and the insert are not one step, so N starts at the same instant may
 * overshoot the cap by N - 1; the start limiter bounds N).
 */
export const initiateUpload = async ({
  userId,
  purpose,
  filename,
  sizeBytes,
  mediaType,
  isBehindUploadFront,
}: InitiateUploadInput): Promise<InitiateUploadResult> => {
  const limit = await checkUploadStartRateLimit(userId);
  if (!limit.success) {
    return {
      status: "rate_limited",
      retryAfterSeconds: getRateLimitResetSeconds(limit.reset),
    };
  }

  if (sizeBytes === 0) {
    return { status: "empty_file" };
  }

  const maxSizeBytes = MAX_UPLOAD_BYTES[purpose];
  if (sizeBytes > maxSizeBytes) {
    return { status: "file_too_large", maxSizeBytes };
  }

  const resolvedMediaType = resolveUploadMediaType({
    purpose,
    filename,
    declaredMediaType: mediaType,
  });
  if (!resolvedMediaType) {
    console.warn(
      "[uploads] type refused",
      describeRefusedFile({
        purpose,
        filename,
        declaredMediaType: mediaType,
        sizeBytes,
      })
    );
    return { status: "unsupported_type" };
  }

  const now = Date.now();
  const pendingCount = await countPendingUploadsOfUser({
    userId,
    since: new Date(now - UPLOAD_COMPLETION_WINDOW_MS),
  });
  if (pendingCount >= MAX_PENDING_UPLOADS_PER_USER) {
    return { status: "too_many_pending" };
  }

  const uploadId = randomUUID();
  const pathname = buildUploadPathname({
    userId,
    uploadId,
    filename,
    fallbackExtension: extensionForMediaType(resolvedMediaType),
  });
  const expiresAt = new Date(now + UPLOAD_TOKEN_LIFETIME_MS);
  const request = await signClientUpload({
    pathname,
    mediaType: resolvedMediaType,
    maxSizeBytes,
    validUntil: expiresAt,
    baseUrl: isBehindUploadFront
      ? (getUploadFrontUrl() ?? undefined)
      : undefined,
  });

  await insertUpload({
    id: uploadId,
    userId,
    purpose,
    pathname,
    filename,
    declaredMediaType: resolvedMediaType,
    declaredSizeBytes: sizeBytes,
    maxSizeBytes,
    expiresAt,
  });

  return {
    status: "started",
    uploadId,
    mediaType: resolvedMediaType,
    maxSizeBytes,
    expiresAt,
    request,
  };
};
