import { describe, expect, it } from "vitest";

import { formatDayLabel } from "@/app/account/spending/_lib/day-label";
import {
  formatFirstOfMonth,
  formatMonthTitle,
  hasEarlierMonth,
  parseMonthParam,
  shiftMonth,
  toMoscowMonth,
} from "@/app/account/spending/_lib/month";

const LABELS = { today: "Сегодня", yesterday: "Вчера" };

describe("spending months", () => {
  it("counts a late evening of the 31st as the next month in Moscow", () => {
    // Act
    const month = toMoscowMonth(new Date("2026-12-31T21:30:00.000Z"));

    // Assert
    expect(month).toBe("2027-01");
  });

  it.each([
    [null, "2026-12"],
    ["", "2026-12"],
    ["2026-13", "2026-12"],
    ["2027-01", "2026-12"],
    ["декабрь", "2026-12"],
    ["2026-11", "2026-11"],
  ])("reads ?month=%s as %s", (value, expected) => {
    // Act
    const month = parseMonthParam(value, "2026-12");

    // Assert
    expect(month).toBe(expected);
  });

  it("steps over the year", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2025-12", 1)).toBe("2026-01");
  });

  it("names the year only when it is not the current one", () => {
    expect(formatMonthTitle("2026-12", "2026-12")).toBe("Декабрь");
    expect(formatMonthTitle("2025-12", "2026-12")).toBe("Декабрь 2025");
    expect(formatFirstOfMonth("2026-12")).toBe("1 декабря");
  });
});

describe("formatDayLabel", () => {
  // 01:00 on the 1st of January in Moscow.
  const now = new Date("2026-12-31T22:00:00.000Z");

  it.each([
    ["2027-01-01", "Сегодня"],
    ["2026-12-31", "Вчера"],
    ["2026-12-22", "22 декабря 2026 г."],
  ])("calls %s «%s»", (day, label) => {
    // Act
    const result = formatDayLabel(day, now, LABELS);

    // Assert
    expect(result).toBe(label);
  });

  it("leaves out the current year", () => {
    expect(formatDayLabel("2027-01-05", new Date("2027-02-01"), LABELS)).toBe(
      "5 января"
    );
  });
});

describe("hasEarlierMonth", () => {
  it.each([
    ["2026-12", "2026-10", false, true],
    ["2026-10", "2026-10", true, false],
    ["2026-12", null, true, false],
    ["2026-12", undefined, false, false],
    ["2026-12", undefined, true, true],
  ])(
    "from %s with first month %s and failure %s is %s",
    (month, firstMonth, hasFailed, expected) => {
      expect(hasEarlierMonth(month, firstMonth, hasFailed)).toBe(expected);
    }
  );
});
