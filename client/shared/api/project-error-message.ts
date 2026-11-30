import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  type ErrorMessage,
  readErrorDataNumber,
} from "@/client/shared/api/error-message";
import { getApiErrorCode, getApiErrorReason } from "@/client/shared/api/errors";

/**
 * The project-limit text with the limit from `data.limit`, or `null` for any
 * other error (the caller then shows its own text).
 */
export const getProjectLimitMessage = (error: unknown): ErrorMessage | null => {
  if (
    getApiErrorCode(error) !== "CONFLICT" ||
    getApiErrorReason(error) !== "project_limit_reached"
  ) {
    return null;
  }
  const limit = readErrorDataNumber(error, "limit");
  if (limit === undefined) {
    return null;
  }

  return {
    key: DOMAIN_API_ERROR_MESSAGE_KEYS.projectLimitReached,
    values: { limit: String(limit) },
  };
};
