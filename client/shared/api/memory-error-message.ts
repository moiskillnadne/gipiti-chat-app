import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  type ErrorMessage,
  readErrorDataNumber,
} from "@/client/shared/api/error-message";
import { getApiErrorCode, getApiErrorReason } from "@/client/shared/api/errors";

/**
 * The text of a fact that was refused (the memory is full or holds it already,
 * or the chosen project is gone), or `null` for any other error (the caller
 * then shows its own text).
 */
export const getMemoryErrorMessage = (error: unknown): ErrorMessage | null => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);
  if (code === "NOT_FOUND" && reason === "project_not_found") {
    return {
      key: DOMAIN_API_ERROR_MESSAGE_KEYS.memoryProjectGone,
      values: {},
    };
  }
  if (code === "BAD_REQUEST" && reason === "invalid_text") {
    return {
      key: DOMAIN_API_ERROR_MESSAGE_KEYS.memoryInvalidText,
      values: {},
    };
  }
  if (code !== "CONFLICT") {
    return null;
  }
  if (reason === "fact_exists") {
    return { key: DOMAIN_API_ERROR_MESSAGE_KEYS.factExists, values: {} };
  }
  const limit = readErrorDataNumber(error, "limit");
  if (reason !== "memory_full" || limit === undefined) {
    return null;
  }

  return {
    key: DOMAIN_API_ERROR_MESSAGE_KEYS.memoryFull,
    values: { limit: String(limit) },
  };
};
