import { describe, expect, it } from "vitest";

import { FlagError, readFlag, readHoldout, readRepeat } from "../flags";

describe("memory eval flags", () => {
  it("reads values and defaults", () => {
    const args = ["--scope", "account", "--holdout", "only", "--repeat", "5"];

    expect(readRepeat(args)).toBe(5);
    expect(readRepeat([])).toBe(1);
    expect(readHoldout(args)).toBe("only");
    expect(readHoldout([])).toBeUndefined();
    expect(readFlag([], "--models")).toBeUndefined();
  });

  it.each([
    ["--repeat"],
    ["--repeat", "0"],
    ["--repeat", "2.5"],
    ["--repeat", "five"],
    ["--repeat", "--scope", "account"],
  ])("refuses %j", (...args) => {
    expect(() => readRepeat(args)).toThrow(FlagError);
  });

  it.each([
    ["--scope", "account", "--holdout"],
    ["--scope", "account", "--holdout", "all"],
    ["--scope", "project", "--holdout", "only"],
    ["--holdout", "skip"],
  ])("refuses %j", (...args) => {
    expect(() => readHoldout(args)).toThrow(FlagError);
  });
});
