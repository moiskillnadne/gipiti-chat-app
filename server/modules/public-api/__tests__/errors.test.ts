import { describe, expect, it } from "vitest";

import {
  buildPublicApiErrorResponse,
  PUBLIC_API_ERRORS,
  type PublicApiErrorCode,
} from "../errors";

// Russian text, then " / ", then English text.
const RUSSIAN_THEN_ENGLISH = /[А-Яа-яЁё]+.* \/ .*[A-Za-z]/;

const ALL_CODES = Object.keys(PUBLIC_API_ERRORS) as PublicApiErrorCode[];

describe("the public API error table", () => {
  it.each([
    ["invalid_api_key", 401, "authentication_error"],
    ["api_key_revoked", 401, "authentication_error"],
    ["api_key_expired", 401, "authentication_error"],
    ["api_disabled", 403, "permission_error"],
    ["email_not_verified", 403, "permission_error"],
    ["subscription_required", 403, "permission_error"],
    ["model_not_found", 404, "invalid_request_error"],
    ["method_not_allowed", 405, "invalid_request_error"],
    ["rate_limit_exceeded", 429, "rate_limit_error"],
    ["internal_error", 500, "api_error"],
    ["service_unavailable", 503, "api_error"],
  ] as const)("answers %s with %i and type %s", async (code, status, type) => {
    // Act
    const response = buildPublicApiErrorResponse(code);

    // Assert
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      error: {
        message: PUBLIC_API_ERRORS[code].message,
        type,
        code,
        param: null,
      },
    });
  });

  it.each(ALL_CODES)("gives %s a Russian and an English message", (code) => {
    expect(PUBLIC_API_ERRORS[code].message).toMatch(RUSSIAN_THEN_ENGLISH);
  });

  it.each(ALL_CODES)(
    "sends %s as uncached JSON without CORS headers",
    (code) => {
      // Act
      const { headers } = buildPublicApiErrorResponse(code);

      // Assert
      expect(headers.get("content-type")).toBe("application/json");
      expect(headers.get("cache-control")).toBe("no-store");
      expect(headers.get("access-control-allow-origin")).toBeNull();
    }
  );

  it("adds Retry-After to a 429, rounded up to whole seconds, at least 1", () => {
    expect(
      buildPublicApiErrorResponse("rate_limit_exceeded", {
        retryAfterSeconds: 12.2,
      }).headers.get("retry-after")
    ).toBe("13");
    expect(
      buildPublicApiErrorResponse("rate_limit_exceeded", {
        retryAfterSeconds: 0,
      }).headers.get("retry-after")
    ).toBe("1");
  });

  it("sends no Retry-After on other statuses or when none is known", () => {
    expect(
      buildPublicApiErrorResponse("internal_error", {
        retryAfterSeconds: 5,
      }).headers.get("retry-after")
    ).toBeNull();
    expect(
      buildPublicApiErrorResponse("rate_limit_exceeded").headers.get(
        "retry-after"
      )
    ).toBeNull();
  });
});
