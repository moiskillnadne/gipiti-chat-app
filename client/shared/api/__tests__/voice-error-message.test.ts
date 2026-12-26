import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import { DOMAIN_API_ERROR_MESSAGE_KEYS } from "@/client/shared/api/domain-error-keys";
import {
  formatVoiceResetTime,
  getVoiceErrorMessage,
  isUnverifiedEmailError,
} from "@/client/shared/api/voice-error-message";

const refusal = (code: string, data: unknown) => new ORPCError(code, { data });

describe("getVoiceErrorMessage", () => {
  it("names the reset time for the daily limit", () => {
    const message = getVoiceErrorMessage(
      refusal("TOO_MANY_REQUESTS", {
        reason: "daily_limit_reached",
        resetAt: "2026-12-08T00:00:00.000Z",
      }),
      { locale: "ru-RU", timeZone: "Europe/Moscow" }
    );

    expect(message).toEqual({
      key: DOMAIN_API_ERROR_MESSAGE_KEYS.voiceDailyLimit,
      values: { time: "03:00" },
    });
  });

  it("maps an unavailable feature", () => {
    const message = getVoiceErrorMessage(
      refusal("FORBIDDEN", { reason: "voice_unavailable" })
    );

    expect(message?.key).toBe(DOMAIN_API_ERROR_MESSAGE_KEYS.voiceUnavailable);
  });

  it("maps an unverified email", () => {
    const message = getVoiceErrorMessage(
      refusal("FORBIDDEN", { reason: "email_not_verified" })
    );

    expect(message?.key).toBe(
      DOMAIN_API_ERROR_MESSAGE_KEYS.voiceEmailNotVerified
    );
  });

  it("uses the code-based text for a start rate limit", () => {
    const message = getVoiceErrorMessage(
      refusal("TOO_MANY_REQUESTS", {
        reason: "rate_limited",
        retryAfterSeconds: 30,
      })
    );

    expect(message?.key).toBe("api.TOO_MANY_REQUESTS");
  });

  it("falls back to the network text when the request never arrived", () => {
    expect(getVoiceErrorMessage(new TypeError("Failed to fetch"))?.key).toBe(
      "api.network"
    );
  });

  it("shows nothing for a cancelled call", () => {
    const aborted = new DOMException("aborted", "AbortError");

    expect(getVoiceErrorMessage(aborted)).toBeNull();
  });
});

describe("isUnverifiedEmailError", () => {
  it("recognises the unverified email refusal", () => {
    const error = refusal("FORBIDDEN", { reason: "email_not_verified" });

    expect(isUnverifiedEmailError(error)).toBe(true);
  });

  it.each([
    ["another reason", refusal("FORBIDDEN", { reason: "voice_unavailable" })],
    ["another code", refusal("CONFLICT", { reason: "email_not_verified" })],
    ["a plain error", new Error("email_not_verified")],
  ])("rejects %s", (_name, error) => {
    expect(isUnverifiedEmailError(error)).toBe(false);
  });
});

describe("formatVoiceResetTime", () => {
  it("returns an empty string for an unreadable date", () => {
    expect(formatVoiceResetTime("not a date")).toBe("");
  });
});
