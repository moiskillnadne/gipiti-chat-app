import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
  isNetworkFailure,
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
  /** The answer was lost: the password may or may not have changed. */
  | { kind: "result_unknown"; messageKey: string }
  /** A 401 after a lost answer: an earlier attempt may have changed it. */
  | { kind: "sign_in_again_uncertain" }
  /** Anything else; `messageKey` is null when there is nothing to show. */
  | { kind: "form"; messageKey: string | null };

/**
 * What a failed `POST /auth/password/change` means for the form. A wrong
 * current password is a 401 too, so the reason tells it from a lost session.
 * With `isResultUnknown` (an earlier answer was lost) no 401 is conclusive:
 * the old password may be wrong because the change went through.
 */
export const describePasswordChangeFailure = (
  error: unknown,
  { isResultUnknown = false }: { isResultUnknown?: boolean } = {}
): PasswordChangeFailure => {
  const code = getApiErrorCode(error);
  const reason = getApiErrorReason(error);

  if (isNetworkFailure(error)) {
    return {
      kind: "result_unknown",
      messageKey: "account.security.password.unknownResult",
    };
  }

  if (code === "UNAUTHORIZED") {
    if (isResultUnknown) {
      return { kind: "sign_in_again_uncertain" };
    }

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
