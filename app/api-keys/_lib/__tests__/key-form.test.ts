import { describe, expect, it } from "vitest";

import {
  buildCreateRequest,
  buildUpdatePatch,
  isEmptyPatch,
  MAX_KEY_NAME_LENGTH,
} from "../key-form";

const OPTIONS = { minorUnits: 2, now: new Date("2026-12-08T10:00:00.000Z") };

const validCreateValues = {
  name: "  Cursor ",
  limit: { kind: "preset", major: 1000 },
  expiry: "never",
  shouldAnswerErrorsAsText: false,
  password: "s3cret-pass",
} as const;

describe("buildCreateRequest", () => {
  it("trims the name and converts the limit to minor units", () => {
    // Act
    const result = buildCreateRequest(validCreateValues, OPTIONS);

    // Assert
    expect(result).toEqual({
      isValid: true,
      request: {
        name: "Cursor",
        spendLimitMinor: 100_000,
        expiresAt: null,
        answerErrorsAsText: false,
        password: "s3cret-pass",
      },
    });
  });

  it("sends the date of a chosen expiry", () => {
    // Act
    const result = buildCreateRequest(
      { ...validCreateValues, expiry: "days30" },
      OPTIONS
    );

    // Assert
    expect(result).toMatchObject({
      isValid: true,
      request: { expiresAt: "2027-01-07T10:00:00.000Z" },
    });
  });

  it("sends null for no limit", () => {
    // Act
    const result = buildCreateRequest(
      { ...validCreateValues, limit: { kind: "none" } },
      OPTIONS
    );

    // Assert
    expect(result).toMatchObject({
      isValid: true,
      request: { spendLimitMinor: null },
    });
  });

  it("reports every missing or wrong field at once", () => {
    // Act
    const result = buildCreateRequest(
      {
        ...validCreateValues,
        name: "   ",
        limit: { kind: "custom", text: "x" },
        password: "",
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({
      isValid: false,
      errors: { name: "required", limit: "invalid", password: "required" },
    });
  });

  it("refuses a name longer than the API takes", () => {
    // Act
    const result = buildCreateRequest(
      { ...validCreateValues, name: "a".repeat(MAX_KEY_NAME_LENGTH + 1) },
      OPTIONS
    );

    // Assert
    expect(result).toMatchObject({
      isValid: false,
      errors: { name: "tooLong" },
    });
  });

  it("accepts a name of exactly the longest length", () => {
    // Act
    const result = buildCreateRequest(
      { ...validCreateValues, name: "a".repeat(MAX_KEY_NAME_LENGTH) },
      OPTIONS
    );

    // Assert
    expect(result.isValid).toBe(true);
  });
});

describe("buildCreateRequest and the option", () => {
  it("sends the chosen value of the errors-as-answer option", () => {
    // Act
    const result = buildCreateRequest(
      { ...validCreateValues, shouldAnswerErrorsAsText: true },
      OPTIONS
    );

    // Assert
    expect(result).toMatchObject({
      isValid: true,
      request: { answerErrorsAsText: true },
    });
  });
});

describe("buildUpdatePatch", () => {
  const existing = {
    name: "Cursor",
    spendLimitMinor: 100_000,
    expiresAt: "2027-01-01T00:00:00.000Z",
    answerErrorsAsText: false,
  };

  it("gives an empty patch when nothing changed", () => {
    // Act
    const result = buildUpdatePatch(
      existing,
      {
        name: "Cursor",
        limit: { kind: "preset", major: 1000 },
        expiry: "keep",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({ isValid: true, patch: {} });
  });

  it("carries only the fields that differ", () => {
    // Act
    const result = buildUpdatePatch(
      existing,
      {
        name: " Dictation ",
        limit: { kind: "preset", major: 1000 },
        expiry: "keep",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({ isValid: true, patch: { name: "Dictation" } });
  });

  it("removes the limit with null", () => {
    // Act
    const result = buildUpdatePatch(
      existing,
      {
        name: "Cursor",
        limit: { kind: "none" },
        expiry: "keep",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({ isValid: true, patch: { spendLimitMinor: null } });
  });

  it("removes the expiry with null and sets a new one with a date", () => {
    // Act
    const removed = buildUpdatePatch(
      existing,
      {
        name: "Cursor",
        limit: { kind: "preset", major: 1000 },
        expiry: "never",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );
    const set = buildUpdatePatch(
      existing,
      {
        name: "Cursor",
        limit: { kind: "preset", major: 1000 },
        expiry: "days90",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(removed).toEqual({ isValid: true, patch: { expiresAt: null } });
    expect(set).toEqual({
      isValid: true,
      patch: { expiresAt: "2027-03-08T10:00:00.000Z" },
    });
  });

  it("refuses an empty name", () => {
    // Act
    const result = buildUpdatePatch(
      existing,
      {
        name: "",
        limit: { kind: "preset", major: 1000 },
        expiry: "keep",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({
      isValid: false,
      errors: { name: "required", limit: undefined },
    });
  });

  it("does not send a null expiry for a key that has none, as in a rename", () => {
    // Arrange
    const neverExpires = { ...existing, expiresAt: null };

    // Act
    const result = buildUpdatePatch(
      neverExpires,
      {
        name: "Renamed",
        limit: { kind: "preset", major: 1000 },
        expiry: "never",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({ isValid: true, patch: { name: "Renamed" } });
  });

  it("still sets an expiry on a key that has none", () => {
    // Arrange
    const neverExpires = { ...existing, expiresAt: null };

    // Act
    const result = buildUpdatePatch(
      neverExpires,
      {
        name: "Cursor",
        limit: { kind: "preset", major: 1000 },
        expiry: "days30",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({
      isValid: true,
      patch: { expiresAt: "2027-01-07T10:00:00.000Z" },
    });
  });

  it("lets a rename through when the stored limit is above the typed-amount cap", () => {
    // Arrange: 5 000 000 in major units, the cap being 1 000 000.
    const hugeLimit = { ...existing, spendLimitMinor: 500_000_000 };

    // Act
    const result = buildUpdatePatch(
      hugeLimit,
      {
        name: "Renamed",
        limit: { kind: "custom", text: "5000000" },
        expiry: "keep",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert: no limit error and no limit in the patch.
    expect(result).toEqual({ isValid: true, patch: { name: "Renamed" } });
  });

  it("still checks a limit the user changed above the cap", () => {
    // Arrange
    const hugeLimit = { ...existing, spendLimitMinor: 500_000_000 };

    // Act
    const result = buildUpdatePatch(
      hugeLimit,
      {
        name: "Cursor",
        limit: { kind: "custom", text: "6000000" },
        expiry: "keep",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toMatchObject({
      isValid: false,
      errors: { limit: "tooLarge" },
    });
  });

  it("sees an untouched limit with no cap as no change", () => {
    // Arrange
    const noLimit = { ...existing, spendLimitMinor: null };

    // Act
    const result = buildUpdatePatch(
      noLimit,
      {
        name: "Cursor",
        limit: { kind: "none" },
        expiry: "keep",
        shouldAnswerErrorsAsText: false,
      },
      OPTIONS
    );

    // Assert
    expect(result).toEqual({ isValid: true, patch: {} });
  });

  it("sends the option only when it differs from the stored one", () => {
    // Arrange
    const values = {
      name: "Cursor",
      limit: { kind: "preset", major: 1000 },
      expiry: "keep",
    } as const;

    // Act
    const turnedOn = buildUpdatePatch(
      existing,
      { ...values, shouldAnswerErrorsAsText: true },
      OPTIONS
    );
    const turnedOff = buildUpdatePatch(
      { ...existing, answerErrorsAsText: true },
      { ...values, shouldAnswerErrorsAsText: false },
      OPTIONS
    );
    const unchanged = buildUpdatePatch(
      { ...existing, answerErrorsAsText: true },
      { ...values, shouldAnswerErrorsAsText: true },
      OPTIONS
    );

    // Assert
    expect(turnedOn).toEqual({
      isValid: true,
      patch: { answerErrorsAsText: true },
    });
    expect(turnedOff).toEqual({
      isValid: true,
      patch: { answerErrorsAsText: false },
    });
    expect(unchanged).toEqual({ isValid: true, patch: {} });
  });
});

describe("isEmptyPatch", () => {
  it("is true only for a patch with no fields", () => {
    // Act and Assert
    expect(isEmptyPatch({})).toBe(true);
    expect(isEmptyPatch({ expiresAt: null })).toBe(false);
  });
});
