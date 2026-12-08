import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import { readErrorDataMoney } from "@/client/shared/api/error-message";
import { getPaymentIntentErrorMessage } from "@/client/shared/api/payment-error-message";
import errors from "@/messages/ru.errors.json" with { type: "json" };

const NBSP_REGEX = / /g;

const apiError = (code: string, data?: unknown): ORPCError<string, unknown> =>
  new ORPCError(code, { data });

describe("getPaymentIntentErrorMessage", () => {
  it.each([
    ["CONFLICT", "already_subscribed", "api.paymentAlreadySubscribed"],
    ["CONFLICT", "idempotency_key_spent", "api.paymentRetry"],
    ["CONFLICT", "idempotency_key_mismatch", "api.paymentRetry"],
    ["BAD_REQUEST", "idempotency_key_required", "api.paymentRetry"],
    ["BAD_REQUEST", "idempotency_key_invalid", "api.paymentRetry"],
    ["BAD_REQUEST", "invalid_plan", "api.paymentInvalidPlan"],
    ["FORBIDDEN", "topup_unavailable", "api.paymentTopupUnavailable"],
    ["FORBIDDEN", "subscription_required", "api.paymentSubscriptionRequired"],
  ])("gives %s with reason %s its own text", (code, reason, expectedKey) => {
    // Arrange
    const error = apiError(code, { reason });

    // Act
    const message = getPaymentIntentErrorMessage(error);

    // Assert
    expect(message).toEqual({ key: expectedKey, values: {} });
  });

  it("tells the user to manage the subscription they already have", () => {
    // Arrange
    const error = apiError("CONFLICT", { reason: "already_subscribed" });

    // Act
    const message = getPaymentIntentErrorMessage(error);

    // Assert
    expect(errors.api.paymentAlreadySubscribed).toContain("подписк");
    expect(message?.key).toBe("api.paymentAlreadySubscribed");
  });

  it("puts the bounds of an invalid top-up amount into the text", () => {
    // Arrange
    const error = apiError("BAD_REQUEST", {
      reason: "invalid_amount",
      min: { amountMinor: 50_000, currencyCode: "RUB" },
      max: { amountMinor: 10_000_000, currencyCode: "RUB" },
    });

    // Act
    const message = getPaymentIntentErrorMessage(error);

    // Assert
    expect(message?.key).toBe("api.paymentInvalidAmount");
    expect(message?.values.min.replace(NBSP_REGEX, " ")).toBe("500 ₽");
    expect(message?.values.max.replace(NBSP_REGEX, " ")).toBe("100 000 ₽");
  });

  it("falls back to the generic text for an invalid amount without bounds", () => {
    // Arrange
    const error = apiError("BAD_REQUEST", { reason: "invalid_amount" });

    // Act
    const message = getPaymentIntentErrorMessage(error);

    // Assert
    expect(message).toEqual({ key: "api.BAD_REQUEST", values: {} });
  });

  it("says there were too many attempts on a 429", () => {
    // Arrange
    const error = apiError("TOO_MANY_REQUESTS", { retryAfterSeconds: 30 });

    // Act
    const message = getPaymentIntentErrorMessage(error);

    // Assert
    expect(message).toEqual({ key: "api.paymentTooManyAttempts", values: {} });
  });

  it("uses the generic text of a code with an unknown reason", () => {
    // Arrange
    const error = apiError("CONFLICT", { reason: "something_new" });

    // Act
    const message = getPaymentIntentErrorMessage(error);

    // Assert
    expect(message).toEqual({ key: "api.CONFLICT", values: {} });
  });

  it("says there is no connection when the request never reached the server", () => {
    // Act
    const message = getPaymentIntentErrorMessage(new TypeError("offline"));

    // Assert
    expect(message).toEqual({ key: "api.network", values: {} });
  });

  it("gives nothing for a call the page cancelled", () => {
    // Arrange
    const abort = new DOMException("aborted", "AbortError");

    // Act and Assert
    expect(getPaymentIntentErrorMessage(abort)).toBeNull();
  });

  it("only returns keys that exist in ru.errors.json", () => {
    // Arrange
    const errorsToTry = [
      apiError("CONFLICT", { reason: "already_subscribed" }),
      apiError("CONFLICT", { reason: "idempotency_key_spent" }),
      apiError("BAD_REQUEST", { reason: "invalid_plan" }),
      apiError("FORBIDDEN", { reason: "topup_unavailable" }),
      apiError("FORBIDDEN", { reason: "subscription_required" }),
      apiError("TOO_MANY_REQUESTS"),
    ];

    // Act
    const keys = errorsToTry.map(
      (error) => getPaymentIntentErrorMessage(error)?.key
    );

    // Assert
    for (const key of keys) {
      expect(Object.keys(errors.api)).toContain(key?.replace("api.", ""));
    }
  });
});

describe("readErrorDataMoney", () => {
  it("reads a well-formed money field", () => {
    // Arrange
    const error = apiError("BAD_REQUEST", {
      min: { amountMinor: 100, currencyCode: "RUB" },
    });

    // Act and Assert
    expect(readErrorDataMoney(error, "min")).toEqual({
      amountMinor: 100,
      currencyCode: "RUB",
    });
  });

  it.each([
    ["a missing field", { reason: "x" }],
    ["a string", { min: "100" }],
    ["a money without a code", { min: { amountMinor: 100 } }],
    [
      "a money with a string amount",
      { min: { amountMinor: "1", currencyCode: "RUB" } },
    ],
  ])("gives nothing for %s", (_label, data) => {
    // Act and Assert
    expect(readErrorDataMoney(apiError("BAD_REQUEST", data), "min")).toBe(
      undefined
    );
  });

  it("gives nothing for an error that is not from the API", () => {
    // Act and Assert
    expect(readErrorDataMoney(new Error("boom"), "min")).toBeUndefined();
  });
});
