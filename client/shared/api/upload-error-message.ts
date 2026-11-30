import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  type ErrorMessage,
  readErrorDataNumber,
} from "@/client/shared/api/error-message";
import {
  type ApiErrorMessageKey,
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import type { UploadPurpose } from "@/client/shared/api/upload-file";
import { formatFileSize } from "@/lib/attachments/attachment-display";

const UNSUPPORTED_TYPE_KEY_BY_PURPOSE: Record<
  UploadPurpose,
  ApiErrorMessageKey
> = {
  chat_attachment: DOMAIN_API_ERROR_MESSAGE_KEYS.uploadUnsupportedChatType,
  project_file: DOMAIN_API_ERROR_MESSAGE_KEYS.uploadUnsupportedProjectType,
};

/**
 * Which text to show when a file could not be uploaded or attached. Refusals
 * the user can act on (empty, too large, wrong type, too many at once) have
 * their own text; a failed store gets one; any other failure of the file is
 * the generic "could not upload". Failures that are not about the file
 * (signed out, offline) fall back to the generic API texts.
 *
 * `stage` says which call failed: `attach` keeps NOT_FOUND as "project gone".
 *
 * Returns `null` when the call was cancelled by the page itself.
 */
export const getUploadErrorMessage = (
  error: unknown,
  {
    purpose,
    fileName,
    stage = "upload",
  }: { purpose: UploadPurpose; fileName: string; stage?: "upload" | "attach" }
): ErrorMessage | null => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  if (code === "BAD_REQUEST" && reason === "empty_file") {
    return { key: keys.uploadEmptyFile, values: { name: fileName } };
  }
  if (code === "PAYLOAD_TOO_LARGE") {
    const maxSizeBytes = readErrorDataNumber(error, "maxSizeBytes");
    if (maxSizeBytes !== undefined) {
      return {
        key: keys.uploadTooLarge,
        values: { limit: formatFileSize(maxSizeBytes) },
      };
    }
  }
  if (code === "UNSUPPORTED_MEDIA_TYPE") {
    return { key: UNSUPPORTED_TYPE_KEY_BY_PURPOSE[purpose], values: {} };
  }
  if (code === "TOO_MANY_REQUESTS" && reason === "too_many_pending") {
    return { key: keys.uploadTooManyPending, values: {} };
  }
  if (code === "UPSTREAM_ERROR" || code === "BAD_GATEWAY") {
    return { key: keys.uploadStoreUnavailable, values: {} };
  }
  // From `complete` a 404 is an upload that expired or is unknown; from the
  // attach call it means the project is gone, which the generic text says.
  if (code === "CONFLICT" || (code === "NOT_FOUND" && stage === "upload")) {
    return { key: keys.uploadFailed, values: {} };
  }

  const genericKey = getApiErrorMessageKey(error);
  if (genericKey === null) {
    return null;
  }

  return {
    key: genericKey === "api.unknown" ? keys.uploadFailed : genericKey,
    values: {},
  };
};
