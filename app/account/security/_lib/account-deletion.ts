import { readErrorDataNumber } from "@/client/shared/api/error-message";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
  isApiError,
} from "@/client/shared/api/errors";
import type { MoneyDto } from "@/client/shared/api/types";

const TEXTS = "account.security.deletion";

export type DeletionField = "confirm" | "password" | "code";

/** Message keys from the root of the dictionary. */
export type DeletionFieldErrors = Partial<Record<DeletionField, string>>;

/** What would be lost; null when nothing is: no balance, zero or a debt. */
export const toForfeit = (
  total: MoneyDto | null | undefined
): MoneyDto | null => (total && total.amountMinor > 0 ? total : null);

export const validateDeletion = ({
  hasPassword,
  password,
  code,
  hasForfeit,
  isConfirmed,
}: {
  hasPassword: boolean;
  password: string;
  /** The typed digits of an account without a password. */
  code: string;
  hasForfeit: boolean;
  isConfirmed: boolean;
}): DeletionFieldErrors => {
  const errors: DeletionFieldErrors = {};

  if (hasForfeit && !isConfirmed) {
    errors.confirm = `${TEXTS}.confirmRequired`;
  }
  if (hasPassword && !password) {
    errors.password = `${TEXTS}.passwordRequired`;
  }
  if (!hasPassword && code.length !== 6) {
    errors.code = `${TEXTS}.codeRequired`;
  }

  return errors;
};

export type DeletionFailure =
  | { kind: "field"; field: "password" | "code"; messageKey: string }
  /** More would be lost than the person agreed to. */
  | { kind: "balance_changed"; current: MoneyDto }
  /**
   * The API refused, and said so: nothing was deleted. With
   * `mayHaveStoppedRenewal` the subscription may no longer renew.
   */
  | { kind: "form"; messageKey: string; mayHaveStoppedRenewal?: boolean }
  | { kind: "session_lost" }
  /** No answer that can be trusted: deleted or not, nobody knows. */
  | { kind: "result_unknown" };

const readCurrentBalance = (error: unknown): MoneyDto | null => {
  const data = isApiError(error) ? error.data : null;
  const balance = (data as { balance?: MoneyDto } | null | undefined)?.balance;

  return typeof balance?.amountMinor === "number" ? balance : null;
};

const describeForbidden = (error: unknown): DeletionFailure => {
  switch (getApiErrorReason(error)) {
    case "invalid_password":
      return {
        kind: "field",
        field: "password",
        messageKey: `${TEXTS}.wrongPassword`,
      };
    case "invalid_code":
      return { kind: "field", field: "code", messageKey: `${TEXTS}.wrongCode` };
    case "account_deletion_unavailable":
      return { kind: "form", messageKey: `${TEXTS}.unavailable` };
    default:
      return { kind: "form", messageKey: "errors.api.FORBIDDEN" };
  }
};

/** What a failed `POST /me/deletion` means for the dialog. */
export const describeDeletionFailure = (error: unknown): DeletionFailure => {
  switch (getApiErrorCode(error)) {
    case "UNAUTHORIZED":
      return { kind: "session_lost" };
    case "FORBIDDEN":
      return describeForbidden(error);
    case "CONFLICT": {
      const current = readCurrentBalance(error);

      return current
        ? { kind: "balance_changed", current }
        : { kind: "form", messageKey: "errors.api.CONFLICT" };
    }
    case "BAD_REQUEST":
      return { kind: "form", messageKey: "errors.api.BAD_REQUEST" };
    case "TOO_MANY_REQUESTS":
      return { kind: "form", messageKey: `${TEXTS}.tooManyAttempts` };
    case "SERVICE_UNAVAILABLE":
      return getApiErrorReason(error) === "try_later"
        ? {
            kind: "form",
            messageKey: `${TEXTS}.busy`,
            mayHaveStoppedRenewal: true,
          }
        : { kind: "form", messageKey: `${TEXTS}.tryLater` };
    case "UPSTREAM_ERROR":
      return getApiErrorReason(error) === "subscription_not_cancelled"
        ? {
            kind: "form",
            messageKey: `${TEXTS}.subscriptionNotCancelled`,
            mayHaveStoppedRenewal: true,
          }
        : { kind: "result_unknown" };
    default:
      return { kind: "result_unknown" };
  }
};

/**
 * A dead session ends the visit. After a lost answer it may be the deletion
 * that ended it, so the person is told that instead of being sent away.
 */
export const endDeadSession = async ({
  isResultUnknown,
  showEnded,
  signOut,
}: {
  isResultUnknown: boolean;
  showEnded: () => void;
  /** Resolves to `false` when the session would not end. */
  signOut: () => Promise<boolean>;
}): Promise<boolean> => {
  if (isResultUnknown) {
    showEnded();
    return true;
  }

  return await signOut();
};

export type CodeRequestFailure =
  /** A code was sent less than a minute ago. */
  | { kind: "wait"; seconds: number }
  | { kind: "password_required" }
  | { kind: "session_lost" }
  | { kind: "form"; messageKey: string | null };

/** What a failed `POST /me/deletion/code` means. */
export const describeCodeRequestFailure = (
  error: unknown
): CodeRequestFailure => {
  switch (getApiErrorCode(error)) {
    case "UNAUTHORIZED":
      return { kind: "session_lost" };
    case "CONFLICT":
      return { kind: "password_required" };
    case "SERVICE_UNAVAILABLE":
      return { kind: "form", messageKey: `${TEXTS}.sendFailed` };
    case "TOO_MANY_REQUESTS": {
      const seconds = readErrorDataNumber(error, "retryAfterSeconds");

      return seconds === undefined
        ? { kind: "form", messageKey: `${TEXTS}.tooManyLetters` }
        : { kind: "wait", seconds };
    }
    case "FORBIDDEN":
      return { kind: "form", messageKey: `${TEXTS}.unavailable` };
    default: {
      const errorKey = getApiErrorMessageKey(error);

      return {
        kind: "form",
        messageKey: errorKey ? `errors.${errorKey}` : null,
      };
    }
  }
};
