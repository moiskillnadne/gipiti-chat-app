import { type ExpiryChoice, resolveExpiresAt } from "./expiry";
import {
  choiceFromLimitMinor,
  isSameLimitChoice,
  type LimitChoice,
  resolveSpendLimit,
} from "./spend-limit";

/** The longest key name the API takes. */
export const MAX_KEY_NAME_LENGTH = 64;

export type KeyFormValues = {
  name: string;
  limit: LimitChoice;
  expiry: ExpiryChoice;
  /** The "errors as answer" option. */
  shouldAnswerErrorsAsText: boolean;
};

export type KeyFormErrors = {
  name?: "required" | "tooLong";
  limit?: "empty" | "invalid" | "tooLarge";
  password?: "required";
};

/** The body of `POST /me/api-keys`. */
export type CreateKeyRequest = {
  name: string;
  spendLimitMinor: number | null;
  expiresAt: string | null;
  answerErrorsAsText: boolean;
  password: string;
};

/** The body of `PATCH /me/api-keys/{keyId}`: only what changed. */
export type UpdateKeyPatch = {
  name?: string;
  spendLimitMinor?: number | null;
  expiresAt?: string | null;
  answerErrorsAsText?: boolean;
};

export type CreateKeyBuild =
  | { isValid: true; request: CreateKeyRequest }
  | { isValid: false; errors: KeyFormErrors };

export type UpdateKeyBuild =
  | { isValid: true; patch: UpdateKeyPatch }
  | { isValid: false; errors: KeyFormErrors };

const validateName = (name: string): KeyFormErrors["name"] => {
  const trimmed = name.trim();
  if (trimmed === "") {
    return "required";
  }

  return trimmed.length > MAX_KEY_NAME_LENGTH ? "tooLong" : undefined;
};

/** Checks the create form and builds the request, or says what is wrong. */
export const buildCreateRequest = (
  values: KeyFormValues & { password: string },
  { minorUnits, now }: { minorUnits: number; now: Date }
): CreateKeyBuild => {
  const nameError = validateName(values.name);
  const limit = resolveSpendLimit(values.limit, minorUnits);
  const hasPassword = values.password.length > 0;

  if (nameError || !limit.isValid || !hasPassword) {
    return {
      isValid: false,
      errors: {
        name: nameError,
        limit: limit.isValid ? undefined : limit.error,
        password: hasPassword ? undefined : "required",
      },
    };
  }

  return {
    isValid: true,
    request: {
      name: values.name.trim(),
      spendLimitMinor: limit.minor,
      expiresAt: resolveExpiresAt(values.expiry, now) ?? null,
      answerErrorsAsText: values.shouldAnswerErrorsAsText,
      password: values.password,
    },
  };
};

/**
 * Checks the details form and builds the patch with the fields that differ
 * from the stored key. An empty patch means there is nothing to save.
 *
 * A field the user left alone is neither checked nor sent: a stored limit
 * above the cap the form puts on a typed amount must not block a rename, and
 * a key with no expiry must not send `expiresAt: null` for a rename.
 */
export const buildUpdatePatch = (
  existing: {
    name: string;
    spendLimitMinor: number | null;
    expiresAt: string | null;
    answerErrorsAsText: boolean;
  },
  values: KeyFormValues,
  { minorUnits, now }: { minorUnits: number; now: Date }
): UpdateKeyBuild => {
  const nameError = validateName(values.name);
  const isLimitUntouched = isSameLimitChoice(
    values.limit,
    choiceFromLimitMinor(existing.spendLimitMinor, minorUnits)
  );
  const limit = isLimitUntouched
    ? ({ isValid: true, minor: existing.spendLimitMinor } as const)
    : resolveSpendLimit(values.limit, minorUnits);

  if (nameError || !limit.isValid) {
    return {
      isValid: false,
      errors: {
        name: nameError,
        limit: limit.isValid ? undefined : limit.error,
      },
    };
  }

  const patch: UpdateKeyPatch = {};
  const trimmedName = values.name.trim();
  if (trimmedName !== existing.name) {
    patch.name = trimmedName;
  }
  if (!isLimitUntouched && limit.minor !== existing.spendLimitMinor) {
    patch.spendLimitMinor = limit.minor;
  }
  const expiresAt = resolveExpiresAt(values.expiry, now);
  const isAlreadyWithoutExpiry =
    expiresAt === null && existing.expiresAt === null;
  if (expiresAt !== undefined && !isAlreadyWithoutExpiry) {
    patch.expiresAt = expiresAt;
  }
  if (values.shouldAnswerErrorsAsText !== existing.answerErrorsAsText) {
    patch.answerErrorsAsText = values.shouldAnswerErrorsAsText;
  }

  return { isValid: true, patch };
};

/** Whether the patch changes nothing, so no request is worth sending. */
export const isEmptyPatch = (patch: UpdateKeyPatch): boolean =>
  Object.keys(patch).length === 0;
