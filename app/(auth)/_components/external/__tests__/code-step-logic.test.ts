import { describe, expect, it } from "vitest";

import {
  formatCountdown,
  readCodeResult,
  readSendResult,
  toCodeDigits,
} from "@/app/(auth)/_components/external/code-step-logic";

describe("toCodeDigits", () => {
  it.each([
    ["482 916", "482916"],
    ["код: 482-916.", "482916"],
    ["4829161", "482916"],
    ["", ""],
  ])("keeps the digits of %j", (typed, digits) => {
    expect(toCodeDigits(typed)).toBe(digits);
  });
});

describe("formatCountdown", () => {
  it.each([
    [42, "0:42"],
    [60, "1:00"],
    [5, "0:05"],
  ])("writes %d seconds as %s", (seconds, text) => {
    expect(formatCountdown(seconds)).toBe(text);
  });
});

describe("readCodeResult", () => {
  it.each([
    "signup_closed",
    "rate_limited",
    "disposable_email",
    "expired",
  ] as const)("goes to /login on %s", (status) => {
    expect(readCodeResult({ status })).toEqual({
      kind: "leave",
      code: status,
    });
  });

  it.each([
    [{ status: "invalid_code", attemptsLeft: 2 }, "wrong"],
    [{ status: "expired_code" }, "expired"],
    [{ status: "too_many_attempts" }, "tooManyAttempts"],
    [{ status: "unavailable" }, "failed"],
    [{ status: "failed" }, "failed"],
  ] as const)("says what %j means", (result, error) => {
    expect(readCodeResult(result)).toEqual({ kind: "error", error });
  });

  it("carries the address to go to after a right code", () => {
    expect(
      readCodeResult({ status: "signed_in", redirectTo: "/projects" })
    ).toEqual({ kind: "accepted", redirectTo: "/projects" });
  });

  it("asks for a separate press when the server does", () => {
    expect(readCodeResult({ status: "needs_confirmation" })).toEqual({
      kind: "confirm",
    });
  });
});

describe("readSendResult", () => {
  it.each(["sent", "wait"] as const)("keeps the wait of %s", (status) => {
    expect(readSendResult({ status, resendInSeconds: 60 })).toEqual({
      kind: status,
      resendInSeconds: 60,
    });
  });

  it.each([
    ["too_many_letters", "tooManyLetters"],
    ["send_failed", "sendFailed"],
    ["failed", "failed"],
  ] as const)("says what %s means", (status, error) => {
    expect(readSendResult({ status })).toEqual({ kind: "error", error });
  });

  it("goes to /login when the attempt is gone", () => {
    expect(readSendResult({ status: "expired" })).toEqual({
      kind: "leave",
      code: "expired",
    });
  });
});
