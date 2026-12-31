import type {
  SignInCodeActionResult,
  SignInEmailActionResult,
} from "@/app/(auth)/external-sign-in-actions";
import type { SignInResultCode } from "@/lib/auth/external-sign-in-paths";

export const CODE_LENGTH = 6;

const NOT_DIGITS = /\D/g;

/** What the status line of the code page says besides its usual hint. */
export type CodeError =
  | "wrong"
  | "expired"
  | "tooManyAttempts"
  | "tooManyLetters"
  | "sendFailed"
  | "failed";

export type CodeOutcome =
  | { kind: "accepted"; redirectTo: string }
  /** The mobile app's trip is over without a sign-in. */
  | { kind: "return"; redirectTo: string }
  | { kind: "confirm" }
  /** The sign-in cannot go on: `/login` says why. */
  | { kind: "leave"; code: SignInResultCode }
  | { kind: "error"; error: CodeError };

export type SendOutcome =
  | { kind: "sent"; resendInSeconds: number }
  /** No letter left the server this time. */
  | { kind: "wait"; resendInSeconds: number }
  | { kind: "invalidEmail" }
  | { kind: "return"; redirectTo: string }
  | { kind: "leave"; code: SignInResultCode }
  | { kind: "error"; error: "tooManyLetters" | "sendFailed" | "failed" };

/** Keeps the digits of what was typed or pasted. */
export const toCodeDigits = (value: string): string =>
  value.replace(NOT_DIGITS, "").slice(0, CODE_LENGTH);

/** `0:42`. */
export const formatCountdown = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export const readCodeResult = (result: SignInCodeActionResult): CodeOutcome => {
  switch (result.status) {
    case "signed_in":
      return { kind: "accepted", redirectTo: result.redirectTo };
    case "app_return":
      return { kind: "return", redirectTo: result.redirectTo };
    case "needs_confirmation":
      return { kind: "confirm" };
    case "signup_closed":
    case "rate_limited":
    case "disposable_email":
    case "expired":
      return { kind: "leave", code: result.status };
    case "invalid_code":
      return { kind: "error", error: "wrong" };
    case "expired_code":
      return { kind: "error", error: "expired" };
    case "too_many_attempts":
      return { kind: "error", error: "tooManyAttempts" };
    default:
      return { kind: "error", error: "failed" };
  }
};

export const readSendResult = (
  result: SignInEmailActionResult
): SendOutcome => {
  switch (result.status) {
    case "sent":
      return { kind: "sent", resendInSeconds: result.resendInSeconds };
    case "app_return":
      return { kind: "return", redirectTo: result.redirectTo };
    case "wait":
      return { kind: "wait", resendInSeconds: result.resendInSeconds };
    case "invalid_email":
      return { kind: "invalidEmail" };
    case "expired":
      return { kind: "leave", code: "expired" };
    case "too_many_letters":
      return { kind: "error", error: "tooManyLetters" };
    case "send_failed":
      return { kind: "error", error: "sendFailed" };
    default:
      return { kind: "error", error: "failed" };
  }
};
