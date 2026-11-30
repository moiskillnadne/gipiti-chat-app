import {
  uploadBadRequestDataSchema,
  uploadConflictDataSchema,
  uploadTooLargeDataSchema,
  uploadTooManyRequestsDataSchema,
  uploadUnsupportedTypeDataSchema,
} from "@/server/api/v1/_schemas/upload";

/** The errors of the upload endpoints that say why in `data`. */

export const uploadTooLargeWithData = {
  PAYLOAD_TOO_LARGE: {
    status: 413,
    message: "The file is too large.",
    data: uploadTooLargeDataSchema,
  },
} as const;

export const uploadUnsupportedTypeWithData = {
  UNSUPPORTED_MEDIA_TYPE: {
    status: 415,
    message: "This type of file is not accepted.",
    data: uploadUnsupportedTypeDataSchema,
  },
} as const;

export const uploadConflictWithReason = {
  CONFLICT: {
    status: 409,
    message: "The upload is not available.",
    data: uploadConflictDataSchema,
  },
} as const;

export const uploadEmptyFileWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The file is empty.",
    data: uploadBadRequestDataSchema,
  },
} as const;

export const uploadTooManyRequestsWithReason = {
  TOO_MANY_REQUESTS: {
    status: 429,
    message: "Too many requests. Try again later.",
    data: uploadTooManyRequestsDataSchema,
  },
} as const;
