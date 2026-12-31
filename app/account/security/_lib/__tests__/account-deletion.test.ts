import { ORPCError } from "@orpc/client";
import { describe, expect, it, vi } from "vitest";

import { messages } from "@/lib/i18n/dictionary";

import {
  describeCodeRequestFailure,
  describeDeletionFailure,
  endDeadSession,
  toForfeit,
  validateDeletion,
} from "../account-deletion";

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const apiError = (code: string, data?: unknown): ORPCError<string, unknown> =>
  new ORPCError(code, { data });

describe("account deletion", () => {
  it.each([
    [null, null],
    [rub(0), null],
    [rub(-500), null],
    [rub(1), rub(1)],
  ])("counts %o as a loss of %o", (total, expected) => {
    expect(toForfeit(total)).toEqual(expected);
  });

  it("asks for the tick only when money would be lost", () => {
    // Arrange
    const input = {
      hasPassword: true,
      password: "secret",
      code: "",
      isConfirmed: false,
    };

    // Act & Assert
    expect(validateDeletion({ ...input, hasForfeit: true })).toEqual({
      confirm: "account.security.deletion.confirmRequired",
    });
    expect(validateDeletion({ ...input, hasForfeit: false })).toEqual({});
  });

  it("asks for a password or six digits, by the account", () => {
    // Arrange
    const input = { password: "", hasForfeit: false, isConfirmed: false };

    // Act & Assert
    expect(
      validateDeletion({ ...input, hasPassword: true, code: "" })
    ).toHaveProperty("password");
    expect(
      validateDeletion({ ...input, hasPassword: false, code: "12345" })
    ).toHaveProperty("code");
    expect(
      validateDeletion({ ...input, hasPassword: false, code: "123456" })
    ).toEqual({});
  });

  it("takes the new amount of a balance that changed", () => {
    expect(
      describeDeletionFailure(
        apiError("CONFLICT", { reason: "balance_changed", balance: rub(900) })
      )
    ).toEqual({ kind: "balance_changed", current: rub(900) });
  });

  it.each([
    ["FORBIDDEN", "invalid_password", "password"],
    ["FORBIDDEN", "invalid_code", "code"],
  ])("puts %s %s at the field", (code, reason, field) => {
    expect(describeDeletionFailure(apiError(code, { reason }))).toMatchObject({
      kind: "field",
      field,
    });
  });

  it.each([
    [apiError("SERVICE_UNAVAILABLE", { reason: "try_later" }), "busy", true],
    [apiError("SERVICE_UNAVAILABLE"), "tryLater", undefined],
    [
      apiError("UPSTREAM_ERROR", { reason: "subscription_not_cancelled" }),
      "subscriptionNotCancelled",
      true,
    ],
  ])("tells %o apart by its reason", (error, text, mayHaveStoppedRenewal) => {
    // Act
    const failure = describeDeletionFailure(error);

    // Assert
    expect(failure).toEqual({
      kind: "form",
      messageKey: `account.security.deletion.${text}`,
      ...(mayHaveStoppedRenewal && { mayHaveStoppedRenewal }),
    });
  });

  it.each([
    new TypeError("fetch failed"),
    apiError("INTERNAL_SERVER_ERROR"),
    apiError("GATEWAY_TIMEOUT"),
    apiError("UPSTREAM_ERROR"),
  ])("claims nothing after %o", (error) => {
    expect(describeDeletionFailure(error)).toEqual({ kind: "result_unknown" });
  });

  it("has a text for every refusal it names", () => {
    // Arrange
    const failures = [
      apiError("UPSTREAM_ERROR", { reason: "subscription_not_cancelled" }),
      apiError("TOO_MANY_REQUESTS"),
      apiError("SERVICE_UNAVAILABLE"),
      apiError("SERVICE_UNAVAILABLE", { reason: "try_later" }),
      apiError("FORBIDDEN", { reason: "account_deletion_unavailable" }),
      apiError("FORBIDDEN", { reason: "invalid_password" }),
      apiError("FORBIDDEN", { reason: "invalid_code" }),
    ];

    // Act
    const keys = failures
      .map(describeDeletionFailure)
      .map((failure) => ("messageKey" in failure ? failure.messageKey : ""));

    // Assert
    const texts = (
      messages as unknown as {
        account: { security: { deletion: Record<string, string> } };
      }
    ).account.security.deletion;
    for (const key of keys) {
      expect(texts[key.split(".").at(-1) ?? ""]).toBeTruthy();
    }
  });

  it.each([
    [true, 1, 0],
    [false, 0, 1],
  ])(
    "ends a dead session, with a lost answer %s",
    async (isResultUnknown, shownTimes, signOutTimes) => {
      // Arrange
      const showEnded = vi.fn();
      const signOut = vi.fn(async (): Promise<boolean> => true);

      // Act
      await endDeadSession({ isResultUnknown, showEnded, signOut });

      // Assert
      expect(showEnded).toHaveBeenCalledTimes(shownTimes);
      expect(signOut).toHaveBeenCalledTimes(signOutTimes);
    }
  );

  it("reads the wait of a letter asked for too soon", () => {
    expect(
      describeCodeRequestFailure(
        apiError("TOO_MANY_REQUESTS", { retryAfterSeconds: 42 })
      )
    ).toEqual({ kind: "wait", seconds: 42 });
  });
});
