import { describe, expect, it } from "vitest";

import { validateApiKeyInput } from "@/server/modules/api-keys/validate-api-key-input";

const NOW = new Date("2026-12-08T12:00:00Z");
const FUTURE = new Date("2027-01-01T00:00:00Z");

describe("validateApiKeyInput", () => {
  it("accepts a complete valid input", () => {
    expect(
      validateApiKeyInput(
        { name: "CI", spendLimitMinor: 50_000, expiresAt: FUTURE },
        NOW
      )
    ).toEqual({ isValid: true });
  });

  it("accepts null limit and expiry, and an empty patch", () => {
    expect(
      validateApiKeyInput({ spendLimitMinor: null, expiresAt: null }, NOW)
    ).toEqual({ isValid: true });
    expect(validateApiKeyInput({}, NOW)).toEqual({ isValid: true });
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["longer than 64 after trim", "a".repeat(65)],
  ])("rejects a name that is %s", (_label, name) => {
    expect(validateApiKeyInput({ name }, NOW)).toEqual({
      isValid: false,
      error: "invalid_name",
    });
  });

  it("accepts a 64-character name padded with spaces", () => {
    expect(
      validateApiKeyInput({ name: `  ${"a".repeat(64)}  ` }, NOW).isValid
    ).toBe(true);
  });

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["fractional", 1.5],
    ["not a number", Number.NaN],
    ["above the safe range", Number.MAX_SAFE_INTEGER + 1],
  ])("rejects a spend limit that is %s", (_label, spendLimitMinor) => {
    expect(validateApiKeyInput({ spendLimitMinor }, NOW)).toEqual({
      isValid: false,
      error: "invalid_spend_limit",
    });
  });

  it.each([
    ["in the past", new Date("2026-12-01T00:00:00Z")],
    ["exactly now", NOW],
    ["an invalid date", new Date("nope")],
  ])("rejects an expiry that is %s", (_label, expiresAt) => {
    expect(validateApiKeyInput({ expiresAt }, NOW)).toEqual({
      isValid: false,
      error: "invalid_expiry",
    });
  });
});
