import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  type ErrorMessage,
  readErrorDataNumber,
} from "@/client/shared/api/error-message";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import type { UploadPurpose } from "@/client/shared/api/upload-file";
import { formatFileSize } from "@/lib/attachments/attachment-display";

/** Formats of PowerPoint that are not read: the old one and those with macros. */
const UNREAD_PRESENTATION = /\.(ppt|pps|pot|pptm|ppsm|potm)$/i;

const getUnsupportedTypeMessage = (
  purpose: UploadPurpose,
  fileName: string
): ErrorMessage => {
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  if (purpose === "chat_attachment" && UNREAD_PRESENTATION.test(fileName)) {
    return { key: keys.uploadUnreadPresentation, values: { name: fileName } };
  }

  return purpose === "project_file"
    ? { key: keys.uploadUnsupportedProjectType, values: {} }
    : { key: keys.uploadUnsupportedChatType, values: { name: fileName } };
};

/**
 * Which text to show when a file could not be uploaded or attached. Refusals
 * the user can act on (empty, too large, wrong type, too many at once) have
 * their own text; a failed store gets one; any other failure of the file is
 * the generic "could not upload". Failures that are not about the file
 * (signed out, offline) fall back to the generic API texts.
 *
 * `stage` says which call failed: `attach` keeps NOT_FOUND as "project gone".
 * `isUnconvertedImage` says the chat sent a picture the browser could not
 * convert, which explains a refusal of its type or its size.
 *
 * Returns `null` when the call was cancelled by the page itself.
 */
export const getUploadErrorMessage = (
  error: unknown,
  {
    purpose,
    fileName,
    stage = "upload",
    isUnconvertedImage = false,
  }: {
    purpose: UploadPurpose;
    fileName: string;
    stage?: "upload" | "attach";
    isUnconvertedImage?: boolean;
  }
): ErrorMessage | null => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);
  const keys = DOMAIN_API_ERROR_MESSAGE_KEYS;

  if (code === "BAD_REQUEST" && reason === "empty_file") {
    return { key: keys.uploadEmptyFile, values: { name: fileName } };
  }
  if (
    isUnconvertedImage &&
    purpose === "chat_attachment" &&
    (code === "UNSUPPORTED_MEDIA_TYPE" || code === "PAYLOAD_TOO_LARGE")
  ) {
    return { key: keys.uploadUnreadableImage, values: { name: fileName } };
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
    return getUnsupportedTypeMessage(purpose, fileName);
  }
  if (code === "TOO_MANY_REQUESTS" && reason === "too_many_pending") {
    return { key: keys.uploadTooManyPending, values: {} };
  }
  if (code === "UPSTREAM_ERROR" || code === "BAD_GATEWAY") {
    return { key: keys.uploadStoreUnavailable, values: {} };
  }
  if (reason === "project_file_limit_reached") {
    const limit = readErrorDataNumber(error, "limit");
    if (limit !== undefined) {
      return {
        key: keys.projectFileLimitReached,
        values: { limit: String(limit) },
      };
    }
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
