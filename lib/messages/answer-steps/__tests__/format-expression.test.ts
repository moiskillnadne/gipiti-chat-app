import { describe, expect, it } from "vitest";
import { formatExpression, formatNumber } from "../format-expression";

/** Writes the non-breaking space between thousands as `_`. */
const format = (expression: string): string =>
  formatExpression(expression).replaceAll("\u00a0", "_");

describe("formatExpression", () => {
  it.each([
    ["150000 * 0.13", "150_000 × 0,13"],
    ["150000*0.13", "150_000 × 0,13"],
    ["10000 / 4 - 2", "10_000 ÷ 4 − 2"],
    ["2026 - 1000", "2026 − 1000"],
    ["pi - 3", "pi − 3"],
    ["-5 + (-3)", "−5 + (−3)"],
    ["5 - -3", "5 − −3"],
    ["2^10", "2^10"],
    ["sqrt(16) * log10(1000)", "sqrt(16) × log10(1000)"],
    ["5 cm to inch", "5 cm to inch"],
    ["10 % 3", "10 % 3"],
  ])("writes %s as %s", (expression, expected) => {
    expect(format(expression)).toBe(expected);
  });

  it.each([
    "max(1500, 2.5)",
    "1e5 * 2",
    "0xFF + 1",
    "2pi",
    "[1, 2] * 2",
    "5!",
    "2 ** 10",
    "15% * 200",
    "1.2.3 + 1",
    "100 * 2\n300 * 3",
    "5\n-3",
    "5 mod -3",
    "5 to -3",
    ".5 * 2",
  ])("leaves %s unchanged when unsure", (expression) => {
    expect(formatExpression(expression)).toBe(expression);
  });
});

describe("formatNumber", () => {
  it.each([
    ["-1234567.5", "−1_234_567,5"],
    ["999", "999"],
    ["2026", "2026"],
    ["10000", "10_000"],
    ["1e+21", "1e+21"],
    ["2 + 3i", "2 + 3i"],
  ])("writes %s as %s", (number, expected) => {
    expect(formatNumber(number).replaceAll("\u00a0", "_")).toBe(expected);
  });
});
