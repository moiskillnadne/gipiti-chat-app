import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import {
  describeRequestCodeFailure,
  describeSetPasswordFailure,
  formatCountdown,
  validateSetPassword,
} from "../set-password";

const TEXTS = "account.security.methods.setPassword";

const apiError = (
  code: string,
  data?: Record<string, unknown>
): ORPCError<string, unknown> => new ORPCError(code, { defined: true, data });

describe("validateSetPassword", () => {
  it("asks for the whole code and matching strong passwords", () => {
    expect(
      validateSetPassword({
        code: "123",
        newPassword: "weak",
        repeatPassword: "other",
      })
    ).toMatchObject({
      code: `${TEXTS}.codeRequired`,
      repeatPassword: "auth.validation.passwordMismatch",
    });
  });

  it("accepts a full code and a strong password", () => {
    expect(
      validateSetPassword({
        code: "123456",
        newPassword: "NewPassword456!",
        repeatPassword: "NewPassword456!",
      })
    ).toEqual({});
  });
});

describe("describeRequestCodeFailure", () => {
  it.each([
    [
      apiError("TOO_MANY_REQUESTS", { retryAfterSeconds: 30 }),
      { kind: "wait", seconds: 30 },
    ],
    [
      apiError("TOO_MANY_REQUESTS", { reason: "too_many_attempts" }),
      { kind: "form", messageKey: `${TEXTS}.tooManyLetters` },
    ],
    [
      apiError("SERVICE_UNAVAILABLE"),
      { kind: "form", messageKey: `${TEXTS}.sendFailed` },
    ],
    [
      apiError("CONFLICT", { reason: "password_already_set" }),
      { kind: "already_set" },
    ],
    [apiError("UNAUTHORIZED"), { kind: "session_lost" }],
  ])("reads %s", (error, expected) => {
    expect(describeRequestCodeFailure(error)).toEqual(expected);
  });
});

describe("describeSetPasswordFailure", () => {
  it("keeps the attempts left of a wrong code", () => {
    expect(
      describeSetPasswordFailure(
        apiError("BAD_REQUEST", { reason: "invalid_code", attemptsLeft: 3 })
      )
    ).toMatchObject({ field: "code", attemptsLeft: 3 });
  });

  it.each([
    ["expired_code", "code", `${TEXTS}.expiredCode`],
    ["weak_password", "newPassword", "account.security.password.weak"],
  ])("puts %s at its field", (reason, field, messageKey) => {
    expect(
      describeSetPasswordFailure(apiError("BAD_REQUEST", { reason }))
    ).toMatchObject({ kind: "field", field, messageKey });
  });

  it("spends the code after too many attempts", () => {
    expect(
      describeSetPasswordFailure(apiError("TOO_MANY_REQUESTS"))
    ).toMatchObject({ field: "code", isCodeSpent: true });
  });

  it("does not call a lost answer a failure", () => {
    expect(describeSetPasswordFailure(new TypeError("fetch"))).toMatchObject({
      kind: "result_unknown",
    });
    expect(
      describeSetPasswordFailure(apiError("UNAUTHORIZED"), {
        isResultUnknown: true,
      })
    ).toEqual({ kind: "sign_in_again_uncertain" });
  });
});

describe("formatCountdown", () => {
  it("writes minutes and seconds", () => {
    expect(formatCountdown(42)).toBe("0:42");
    expect(formatCountdown(61)).toBe("1:01");
  });
});
