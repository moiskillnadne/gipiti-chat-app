import { describe, expect, it } from "vitest";

import {
  choiceFromLimitMinor,
  DEFAULT_LIMIT_CHOICE,
  MAX_CUSTOM_LIMIT_MAJOR,
  resolveSpendLimit,
} from "../spend-limit";

const MINOR_UNITS = 2;

describe("resolveSpendLimit", () => {
  it("turns the default 1 000 rubles into kopecks", () => {
    // Act
    const result = resolveSpendLimit(DEFAULT_LIMIT_CHOICE, MINOR_UNITS);

    // Assert
    expect(result).toEqual({ isValid: true, minor: 100_000 });
  });

  it("gives null for no limit", () => {
    // Act
    const result = resolveSpendLimit({ kind: "none" }, MINOR_UNITS);

    // Assert
    expect(result).toEqual({ isValid: true, minor: null });
  });

  it.each([
    ["1500", 150_000],
    ["1 500", 150_000],
    ["1 500", 150_000],
    ["1500,5", 150_050],
    ["1500.55", 150_055],
    ["0,01", 1],
  ])("reads the own amount %j as %s kopecks", (text, expected) => {
    // Act
    const result = resolveSpendLimit({ kind: "custom", text }, MINOR_UNITS);

    // Assert
    expect(result).toEqual({ isValid: true, minor: expected });
  });

  it("refuses an empty own amount", () => {
    // Act
    const result = resolveSpendLimit(
      { kind: "custom", text: "  " },
      MINOR_UNITS
    );

    // Assert
    expect(result).toEqual({ isValid: false, error: "empty" });
  });

  it.each(["abc", "-5", "1e3", "12,345", "0", "0,00", "1,"])(
    "refuses the own amount %j",
    (text) => {
      // Act
      const result = resolveSpendLimit({ kind: "custom", text }, MINOR_UNITS);

      // Assert
      expect(result).toEqual({ isValid: false, error: "invalid" });
    }
  );

  it("refuses an amount above the cap", () => {
    // Act
    const result = resolveSpendLimit(
      { kind: "custom", text: String(MAX_CUSTOM_LIMIT_MAJOR + 1) },
      MINOR_UNITS
    );

    // Assert
    expect(result).toEqual({ isValid: false, error: "tooLarge" });
  });

  it("accepts the cap itself", () => {
    // Act
    const result = resolveSpendLimit(
      { kind: "custom", text: String(MAX_CUSTOM_LIMIT_MAJOR) },
      MINOR_UNITS
    );

    // Assert
    expect(result.isValid).toBe(true);
  });

  it("respects a currency without minor units", () => {
    // Act
    const result = resolveSpendLimit({ kind: "preset", major: 500 }, 0);

    // Assert
    expect(result).toEqual({ isValid: true, minor: 500 });
  });
});

describe("choiceFromLimitMinor", () => {
  it("describes no limit", () => {
    expect(choiceFromLimitMinor(null, MINOR_UNITS)).toEqual({ kind: "none" });
  });

  it("recognises a preset", () => {
    expect(choiceFromLimitMinor(300_000, MINOR_UNITS)).toEqual({
      kind: "preset",
      major: 3000,
    });
  });

  it("shows another limit as an own amount with a decimal comma", () => {
    expect(choiceFromLimitMinor(150_050, MINOR_UNITS)).toEqual({
      kind: "custom",
      text: "1500,5",
    });
  });
});
