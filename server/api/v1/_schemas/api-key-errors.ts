import {
  apiKeyBadRequestDataSchema,
  apiKeyConflictDataSchema,
  apiKeyForbiddenDataSchema,
  apiKeyTooManyRequestsDataSchema,
} from "@/server/api/v1/_schemas/api-key";

/** The errors of the API key endpoints that say why in `data`. */

export const apiKeyBadRequestWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The key cannot be made or changed as asked.",
    data: apiKeyBadRequestDataSchema,
  },
} as const;

export const apiKeyForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: apiKeyForbiddenDataSchema,
  },
} as const;

export const apiKeyConflictWithLimit = {
  CONFLICT: {
    status: 409,
    message: "The account already holds the most keys it may.",
    data: apiKeyConflictDataSchema,
  },
} as const;

export const apiKeyTooManyRequestsWithRetry = {
  TOO_MANY_REQUESTS: {
    status: 429,
    message: "Too many requests. Try again later.",
    data: apiKeyTooManyRequestsDataSchema,
  },
} as const;
