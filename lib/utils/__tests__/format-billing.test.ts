import { describe, expect, it } from "vitest";

import {
  formatBillingCycle,
  formatRuDate,
  formatRuDateTime,
  formatRuDayMonth,
  formatRuMonth,
} from "@/lib/utils/format-billing";

// 22:00 UTC on the last day of 2029 is already 1 January 2030 in Moscow.
const LATE_EVENING_UTC = new Date("2029-12-31T22:00:00.000Z");

describe("billing dates are Moscow dates", () => {
  it.each([
    ["formatRuDate", formatRuDate, "1 января 2030 г."],
    ["formatRuDayMonth", formatRuDayMonth, "1 января"],
    ["formatRuMonth", formatRuMonth, "январь"],
  ])("%s", (_name, format, expected) => {
    // Act
    const text = format(LATE_EVENING_UTC);

    // Assert
    expect(text).toBe(expected);
  });

  it("agrees with the full date and time", () => {
    // Assert
    expect(formatRuDateTime(LATE_EVENING_UTC)).toContain("1 января 2030");
  });

  it("decides the month and year of a cycle in Moscow", () => {
    // Act
    const text = formatBillingCycle(
      LATE_EVENING_UTC,
      new Date("2030-01-31T12:00:00.000Z")
    );

    // Assert
    expect(text).toBe("1 — 31 января 2030 г.");
  });
});
