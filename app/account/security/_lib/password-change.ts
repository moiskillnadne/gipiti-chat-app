import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import { getPasswordValidationError } from "@/lib/validation/password";

/** The longest password the API accepts. */
export const MAX_PASSWORD_LENGTH = 200;

export type PasswordFields = {
  currentPassword: string;
  newPassword: string;
  repeatPassword: string;
};

export type PasswordFieldName = keyof PasswordFields;

/** Message keys from the root of the dictionary, by the field they belong to. */
export type PasswordFieldErrors = Partial<Record<PasswordFieldName, string>>;

export const EMPTY_PASSWORD_FIELDS: PasswordFields = {
  currentPassword: "",
  newPassword: "",
  repeatPassword: "",
};

export const validatePasswordFields = ({
  currentPassword,
  newPassword,
  repeatPassword,
}: PasswordFields): PasswordFieldErrors => {
  const errors: PasswordFieldErrors = {};
  const newPasswordError = getPasswordValidationError(newPassword);

  if (!currentPassword) {
    errors.currentPassword = "account.security.password.currentRequired";
  }
  if (newPasswordError) {
    errors.newPassword = newPasswordError;
  }
  if (!repeatPassword) {
    errors.repeatPassword = "auth.validation.confirmPasswordRequired";
  } else if (repeatPassword !== newPassword) {
    errors.repeatPassword = "auth.validation.passwordMismatch";
  }

  return errors;
};

export type PasswordChangeFailure =
  /** A refusal that belongs to one field. */
  | { kind: "field"; field: PasswordFieldName; messageKey: string }
  /** The browser's session no longer counts. */
  | { kind: "session_lost" }
  /** Anything else; `messageKey` is null when there is nothing to show. */
  | { kind: "form"; messageKey: string | null };

/**
 * What a failed `POST /auth/password/change` means for the form. A wrong
 * current password is a 401 too, so the reason tells it from a lost session.
 */
export const describePasswordChangeFailure = (
  error: unknown
): PasswordChangeFailure => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);

  if (code === "UNAUTHORIZED") {
    return reason === "invalid_credentials"
      ? {
          kind: "field",
          field: "currentPassword",
          messageKey: "account.security.password.wrongCurrent",
        }
      : { kind: "session_lost" };
  }

  if (code === "BAD_REQUEST" && reason === "weak_password") {
    return {
      kind: "field",
      field: "newPassword",
      messageKey: "account.security.password.weak",
    };
  }

  const errorKey = getApiErrorMessageKey(error);

  return { kind: "form", messageKey: errorKey ? `errors.${errorKey}` : null };
};
