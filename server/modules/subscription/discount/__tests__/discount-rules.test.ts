import { describe, expect, it } from "vitest";

import {
  countCharge,
  discountedPriceMinor,
  uncountCharge,
} from "@/server/modules/subscription/discount/discount-rules";

describe("discountedPriceMinor", () => {
  it.each([
    [99_900, 69_900],
    [500, 300],
    [1000, 700],
  ])("takes 70% of %i, floored to a whole rouble", (full, expected) => {
    expect(discountedPriceMinor(full)).toBe(expected);
  });

  it.each([0, 100])("offers nothing for a price of %i", (full) => {
    expect(discountedPriceMinor(full)).toBeNull();
  });
});

describe("countCharge", () => {
  const live = { isLive: true };

  it("turns a pending discount active with its first charge", () => {
    expect(
      countCharge({ status: "pending", usedCharges: 0, totalCharges: 3 }, live)
    ).toEqual({ status: "active", usedCharges: 1, isBeyond: false });
  });

  it("turns the third charge into restoring", () => {
    expect(
      countCharge({ status: "active", usedCharges: 2, totalCharges: 3 }, live)
    ).toEqual({ status: "restoring", usedCharges: 3, isBeyond: false });
  });

  it("does not count a fourth charge", () => {
    expect(
      countCharge(
        { status: "restoring", usedCharges: 3, totalCharges: 3 },
        live
      )
    ).toEqual({ status: "restoring", usedCharges: 3, isBeyond: true });
  });

  it("reopens the return of the price on a live finished discount", () => {
    expect(
      countCharge({ status: "finished", usedCharges: 3, totalCharges: 3 }, live)
    ).toEqual({ status: "restoring", usedCharges: 3, isBeyond: true });
  });

  it("leaves a finished discount of a closed subscription finished", () => {
    expect(
      countCharge(
        { status: "finished", usedCharges: 1, totalCharges: 3 },
        { isLive: false }
      )
    ).toEqual({ status: "finished", usedCharges: 2, isBeyond: false });
  });
});

describe("uncountCharge", () => {
  it.each([
    ["restoring", "pending"],
    ["finished", "pending"],
    ["active", "active"],
    ["pending", "pending"],
  ] as const)("on a live subscription turns %s into %s", (status, expected) => {
    expect(
      uncountCharge(
        { status, usedCharges: 3, totalCharges: 3 },
        { isLive: true }
      )
    ).toEqual({ status: expected, usedCharges: 2 });
  });

  it("keeps the status of a closed subscription", () => {
    expect(
      uncountCharge(
        { status: "finished", usedCharges: 3, totalCharges: 3 },
        { isLive: false }
      )
    ).toEqual({ status: "finished", usedCharges: 2 });
  });
});
