import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import {
  getApiKeyFormError,
  getRetryAfterMessage,
} from "@/client/shared/api/api-key-error-message";
import { formatCurrency } from "@/lib/billing/money";
import errors from "@/messages/ru.errors.json" with { type: "json" };

const forbidden = (reason: string) =>
  new ORPCError("FORBIDDEN", { data: { reason } });

const badRequest = (reason: string) =>
  new ORPCError("BAD_REQUEST", { data: { reason } });

describe("getApiKeyFormError", () => {
  it("puts a wrong password under the password field", () => {
    // Act
    const result = getApiKeyFormError(forbidden("invalid_password"));

    // Assert
    expect(result).toEqual({
      target: "password",
      message: { key: "api.apiKeyInvalidPassword", values: {} },
    });
  });

  it.each([
    ["api_keys_unavailable", "api.apiKeysUnavailable"],
    ["email_not_verified", "api.apiKeyEmailNotVerified"],
    ["subscription_required", "api.apiKeySubscriptionRequired"],
    ["no_balance", "api.apiKeyNoBalance"],
  ] as const)("gives the %s refusal its own text", (reason, key) => {
    // Act
    const result = getApiKeyFormError(forbidden(reason));

    // Assert
    expect(result).toEqual({ target: "form", message: { key, values: {} } });
  });

  it("says how much is paid of the threshold for purchase_required", () => {
    // Arrange
    const error = new ORPCError("FORBIDDEN", {
      data: {
        reason: "purchase_required",
        paid: { amountMinor: 500, currencyCode: "RUB" },
        required: { amountMinor: 50_000, currencyCode: "RUB" },
      },
    });

    // Act
    const result = getApiKeyFormError(error);

    // Assert
    expect(result).toEqual({
      target: "form",
      message: {
        key: "api.apiKeyPurchaseRequired",
        values: {
          paid: formatCurrency(500, "RUB"),
          required: formatCurrency(50_000, "RUB"),
        },
      },
    });
  });

  it("falls back to the generic text for purchase_required without amounts", () => {
    // Act
    const result = getApiKeyFormError(forbidden("purchase_required"));

    // Assert
    expect(result?.message.key).toBe("api.FORBIDDEN");
  });

  it("falls back to the generic forbidden text for an unknown reason", () => {
    // Act
    const result = getApiKeyFormError(forbidden("cross_site_request"));

    // Assert
    expect(result?.message.key).toBe("api.FORBIDDEN");
  });

  it("names the limit of a full account", () => {
    // Arrange
    const error = new ORPCError("CONFLICT", {
      data: { reason: "api_key_limit_reached", limit: 10 },
    });

    // Act
    const result = getApiKeyFormError(error);

    // Assert
    expect(result?.message).toEqual({
      key: "api.apiKeyLimitReached",
      values: { limit: "10" },
    });
  });

  it.each([
    ["invalid_name", "name", "api.apiKeyInvalidName"],
    ["invalid_spend_limit", "limit", "api.apiKeyInvalidSpendLimit"],
    ["invalid_expiry", "expiry", "api.apiKeyInvalidExpiry"],
  ] as const)("points %s at its field", (reason, target, key) => {
    // Act
    const result = getApiKeyFormError(badRequest(reason));

    // Assert
    expect(result).toEqual({ target, message: { key, values: {} } });
  });

  it("tells how long to wait after a 429 with retryAfterSeconds", () => {
    // Arrange
    const error = new ORPCError("TOO_MANY_REQUESTS", {
      data: { retryAfterSeconds: 90 },
    });

    // Act
    const result = getApiKeyFormError(error);

    // Assert
    expect(result?.message).toEqual({
      key: "api.apiKeyTooManyRequestsMinutes",
      values: { count: "2" },
    });
  });

  it("uses the generic 429 text when no wait time is given", () => {
    // Act
    const result = getApiKeyFormError(new ORPCError("TOO_MANY_REQUESTS"));

    // Assert
    expect(result?.message.key).toBe("api.TOO_MANY_REQUESTS");
  });

  it("explains that the password limiter is down when making a key", () => {
    // Act
    const result = getApiKeyFormError(
      new ORPCError("SERVICE_UNAVAILABLE"),
      "create"
    );

    // Assert
    expect(result?.message.key).toBe("api.apiKeyLimiterUnavailable");
  });

  it("uses the generic unavailable text when changing or revoking a key", () => {
    // Act
    const result = getApiKeyFormError(new ORPCError("SERVICE_UNAVAILABLE"));

    // Assert
    expect(result?.message.key).toBe("api.SERVICE_UNAVAILABLE");
  });

  it("maps a lost connection to the network text", () => {
    // Act
    const result = getApiKeyFormError(new TypeError("fetch failed"));

    // Assert
    expect(result).toEqual({
      target: "form",
      message: { key: "api.network", values: {} },
    });
  });

  it("shows nothing for a call the page cancelled", () => {
    // Arrange
    const error = new DOMException("aborted", "AbortError");

    // Act and Assert
    expect(getApiKeyFormError(error)).toBeNull();
  });

  it("has a text in ru.errors.json for every domain key it can return", () => {
    // Arrange
    const results = [
      forbidden("invalid_password"),
      forbidden("api_keys_unavailable"),
      forbidden("email_not_verified"),
      forbidden("subscription_required"),
      forbidden("no_balance"),
      new ORPCError("CONFLICT", {
        data: { reason: "api_key_limit_reached", limit: 3 },
      }),
      badRequest("invalid_name"),
      badRequest("invalid_spend_limit"),
      badRequest("invalid_expiry"),
      new ORPCError("TOO_MANY_REQUESTS", { data: { retryAfterSeconds: 5 } }),
      new ORPCError("SERVICE_UNAVAILABLE"),
    ].map((error) => getApiKeyFormError(error, "create")?.message.key);
    // The three wait texts, one per unit.
    results.push(
      ...[1, 90, 7200].map((seconds) => getRetryAfterMessage(seconds).key)
    );

    // Act and Assert
    for (const key of results) {
      expect(key).toBeDefined();
      expect(Object.keys(errors.api)).toContain(key?.replace("api.", ""));
    }
  });
});

describe("getRetryAfterMessage", () => {
  it.each([
    [1, "api.apiKeyTooManyRequestsSeconds", 1],
    [30, "api.apiKeyTooManyRequestsSeconds", 30],
    [59.2, "api.apiKeyTooManyRequestsSeconds", 60],
    [60, "api.apiKeyTooManyRequestsMinutes", 1],
    [90, "api.apiKeyTooManyRequestsMinutes", 2],
    [3599, "api.apiKeyTooManyRequestsMinutes", 60],
    [3600, "api.apiKeyTooManyRequestsHours", 1],
    [7201, "api.apiKeyTooManyRequestsHours", 3],
  ] as const)("picks the unit of %s seconds", (seconds, key, count) => {
    // Act and Assert
    expect(getRetryAfterMessage(seconds)).toEqual({ key, count });
  });
});

describe("an account without a password", () => {
  it("is told to set one, not that the password is wrong", () => {
    const result = getApiKeyFormError(forbidden("password_not_set"), "create");

    expect(result).toEqual({
      target: "form",
      message: { key: "api.apiKeyPasswordNotSet", values: {} },
    });
  });
});
