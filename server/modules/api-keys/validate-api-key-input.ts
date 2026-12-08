import { API_KEY_NAME_MAX_LENGTH } from "@/server/modules/api-keys/policy";

export type ApiKeyInputError =
  | "invalid_name"
  | "invalid_spend_limit"
  | "invalid_expiry";

export type ApiKeyInputValidation =
  | { isValid: true }
  | { isValid: false; error: ApiKeyInputError };

type ApiKeyInput = {
  name?: string;
  spendLimitMinor?: number | null;
  expiresAt?: Date | null;
};

const VALID: ApiKeyInputValidation = { isValid: true };

/** Only the fields that are present (not `undefined`) are checked. */
export const validateApiKeyInput = (
  { name, spendLimitMinor, expiresAt }: ApiKeyInput,
  now: Date
): ApiKeyInputValidation => {
  if (name !== undefined) {
    const trimmedLength = name.trim().length;
    if (trimmedLength < 1 || trimmedLength > API_KEY_NAME_MAX_LENGTH) {
      return { isValid: false, error: "invalid_name" };
    }
  }

  if (
    spendLimitMinor !== undefined &&
    spendLimitMinor !== null &&
    !(Number.isSafeInteger(spendLimitMinor) && spendLimitMinor > 0)
  ) {
    return { isValid: false, error: "invalid_spend_limit" };
  }

  if (
    expiresAt !== undefined &&
    expiresAt !== null &&
    !(
      Number.isFinite(expiresAt.getTime()) &&
      expiresAt.getTime() > now.getTime()
    )
  ) {
    return { isValid: false, error: "invalid_expiry" };
  }

  return VALID;
};
