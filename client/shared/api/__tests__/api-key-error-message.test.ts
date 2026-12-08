import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import {
  formatRetryAfter,
  getApiKeyFormError,
} from "@/client/shared/api/api-key-error-message";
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
    ["no_balance", "api.apiKeyNoBalance"],
  ] as const)("gives the %s refusal its own text", (reason, key) => {
    // Act
    const result = getApiKeyFormError(forbidden(reason));

    // Assert
    expect(result).toEqual({ target: "form", message: { key, values: {} } });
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
      key: "api.apiKeyTooManyRequests",
      values: { time: "2 мин" },
    });
  });

  it("uses the generic 429 text when no wait time is given", () => {
    // Act
    const result = getApiKeyFormError(new ORPCError("TOO_MANY_REQUESTS"));

    // Assert
    expect(result?.message.key).toBe("api.TOO_MANY_REQUESTS");
  });

  it("explains that the password limiter is down", () => {
    // Act
    const result = getApiKeyFormError(new ORPCError("SERVICE_UNAVAILABLE"));

    // Assert
    expect(result?.message.key).toBe("api.apiKeyLimiterUnavailable");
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
      forbidden("no_balance"),
      new ORPCError("CONFLICT", {
        data: { reason: "api_key_limit_reached", limit: 3 },
      }),
      badRequest("invalid_name"),
      badRequest("invalid_spend_limit"),
      badRequest("invalid_expiry"),
      new ORPCError("TOO_MANY_REQUESTS", { data: { retryAfterSeconds: 5 } }),
      new ORPCError("SERVICE_UNAVAILABLE"),
    ].map((error) => getApiKeyFormError(error)?.message.key);

    // Act and Assert
    for (const key of results) {
      expect(key).toBeDefined();
      expect(Object.keys(errors.api)).toContain(key?.replace("api.", ""));
    }
  });
});

describe("formatRetryAfter", () => {
  it.each([
    [1, "1 с"],
    [30, "30 с"],
    [59.2, "60 с"],
    [60, "1 мин"],
    [90, "2 мин"],
    [3599, "60 мин"],
    [3600, "1 ч"],
    [7201, "3 ч"],
  ])("formats %s seconds as %s", (seconds, expected) => {
    // Act and Assert
    expect(formatRetryAfter(seconds)).toBe(expected);
  });
});
