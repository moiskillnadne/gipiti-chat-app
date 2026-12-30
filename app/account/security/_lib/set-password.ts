import { readErrorDataNumber } from "@/client/shared/api/error-message";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
  isNetworkFailure,
} from "@/client/shared/api/errors";
import { getPasswordValidationError } from "@/lib/validation/password";

export const CODE_LENGTH = 6;

const TEXTS = "account.security.methods.setPassword";

export type SetPasswordInput = {
  code: string;
  newPassword: string;
  repeatPassword: string;
};

export type SetPasswordFieldName = keyof SetPasswordInput;

/** Message keys from the root of the dictionary, by the field they belong to. */
export type SetPasswordFieldErrors = Partial<
  Record<SetPasswordFieldName, string>
>;

export const validateSetPassword = ({
  code,
  newPassword,
  repeatPassword,
}: SetPasswordInput): SetPasswordFieldErrors => {
  const errors: SetPasswordFieldErrors = {};
  const newPasswordError = getPasswordValidationError(newPassword);

  if (code.length !== CODE_LENGTH) {
    errors.code = `${TEXTS}.codeRequired`;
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

export type RequestCodeFailure =
  /** A code was sent less than a minute ago. */
  | { kind: "wait"; seconds: number }
  | { kind: "already_set" }
  | { kind: "session_lost" }
  | { kind: "form"; messageKey: string | null };

const toGenericKey = (error: unknown): string | null => {
  const errorKey = getApiErrorMessageKey(error);

  return errorKey ? `errors.${errorKey}` : null;
};

/** What a failed request for the letter means. */
export const describeRequestCodeFailure = (
  error: unknown
): RequestCodeFailure => {
  const code = getApiErrorCode(error);

  if (code === "UNAUTHORIZED") {
    return { kind: "session_lost" };
  }
  if (code === "CONFLICT") {
    return { kind: "already_set" };
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return { kind: "form", messageKey: `${TEXTS}.sendFailed` };
  }
  if (code === "TOO_MANY_REQUESTS") {
    const seconds = readErrorDataNumber(error, "retryAfterSeconds");

    return seconds === undefined
      ? { kind: "form", messageKey: `${TEXTS}.tooManyLetters` }
      : { kind: "wait", seconds };
  }

  return { kind: "form", messageKey: toGenericKey(error) };
};

export type SetPasswordFailure =
  | {
      kind: "field";
      field: "code" | "newPassword";
      messageKey: string;
      /** Of a wrong code. */
      attemptsLeft?: number;
      /** The typed code is of no more use. */
      isCodeSpent?: boolean;
    }
  | { kind: "already_set" }
  | { kind: "session_lost" }
  /** The answer was lost: the password may or may not have been set. */
  | { kind: "result_unknown"; messageKey: string }
  /** A 401 after a lost answer: an earlier attempt may have set it. */
  | { kind: "sign_in_again_uncertain" }
  | { kind: "form"; messageKey: string | null };

const describeBadRequest = (error: unknown): SetPasswordFailure | null => {
  switch (getApiErrorReason(error)) {
    case "weak_password":
      return {
        kind: "field",
        field: "newPassword",
        messageKey: "account.security.password.weak",
      };
    case "invalid_code":
      return {
        kind: "field",
        field: "code",
        messageKey: `${TEXTS}.wrongCode`,
        attemptsLeft: readErrorDataNumber(error, "attemptsLeft"),
      };
    case "expired_code":
      return {
        kind: "field",
        field: "code",
        messageKey: `${TEXTS}.expiredCode`,
        isCodeSpent: true,
      };
    default:
      return null;
  }
};

/** What a failed `POST /me/sign-in-methods/password` means for the form. */
export const describeSetPasswordFailure = (
  error: unknown,
  { isResultUnknown = false }: { isResultUnknown?: boolean } = {}
): SetPasswordFailure => {
  const code = getApiErrorCode(error);

  if (isNetworkFailure(error)) {
    return {
      kind: "result_unknown",
      messageKey: "account.security.password.unknownResult",
    };
  }
  if (code === "UNAUTHORIZED") {
    return isResultUnknown
      ? { kind: "sign_in_again_uncertain" }
      : { kind: "session_lost" };
  }
  if (code === "CONFLICT") {
    return { kind: "already_set" };
  }
  if (code === "TOO_MANY_REQUESTS") {
    return {
      kind: "field",
      field: "code",
      messageKey: `${TEXTS}.tooManyAttempts`,
      isCodeSpent: true,
    };
  }

  return (
    (code === "BAD_REQUEST" ? describeBadRequest(error) : null) ?? {
      kind: "form",
      messageKey: toGenericKey(error),
    }
  );
};

/** `m:ss`, for the timer of the next letter. */
export const formatCountdown = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
