import { describe, expect, it } from "vitest";

import {
  describeLastUsed,
  formatDateFull,
  formatDayMonthShort,
  formatMonthName,
  formatNextMonthStart,
} from "../format-key-dates";

describe("date formatting in Moscow time", () => {
  it("shows the day of a date that is still the previous day in UTC", () => {
    // Arrange: 22:30 UTC on 1 December is 01:30 on 2 December in Moscow.
    const iso = "2026-12-01T22:30:00.000Z";

    // Act and Assert
    expect(formatDayMonthShort(iso)).toBe("2 дек");
    expect(formatDateFull(iso)).toContain("2 декабря 2026");
  });

  it("names the month in the nominative", () => {
    expect(formatMonthName(new Date("2026-12-08T10:00:00.000Z"))).toBe(
      "декабрь"
    );
  });

  it("gives the first day of the next Moscow month", () => {
    expect(formatNextMonthStart(new Date("2026-12-08T10:00:00.000Z"))).toBe(
      "1 января"
    );
  });

  it("counts a late evening of the last day as still the old month", () => {
    // 21:30 UTC on 30 November is 00:30 on 1 December in Moscow.
    const now = new Date("2026-11-30T21:30:00.000Z");

    expect(formatMonthName(now)).toBe("декабрь");
    expect(formatNextMonthStart(now)).toBe("1 января");
  });
});

describe("describeLastUsed", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");

  it("says never for a key that was not used", () => {
    expect(describeLastUsed(null, now)).toEqual({ kind: "never" });
  });

  it.each([
    ["2026-12-08T11:59:30.000Z", { kind: "justNow" }],
    ["2026-12-08T12:00:30.000Z", { kind: "justNow" }],
    ["2026-12-08T11:55:00.000Z", { kind: "minutesAgo", count: 5 }],
    ["2026-12-08T09:30:00.000Z", { kind: "hoursAgo", count: 2 }],
  ] as const)("describes %s", (iso, expected) => {
    // Act and Assert
    expect(describeLastUsed(iso, now)).toEqual(expected);
  });

  it("says yesterday with the Moscow time of day", () => {
    // 18:14 UTC the day before is 21:14 in Moscow.
    expect(describeLastUsed("2026-12-07T18:14:00.000Z", now)).toEqual({
      kind: "yesterday",
      time: "21:14",
    });
  });

  it("says yesterday, not hours ago, across the Moscow midnight", () => {
    // 23:00 UTC on 7 December is 02:00 on 8 December in Moscow: today.
    // 20:00 UTC on 6 December is 23:00 on 6 December in Moscow: the day before.
    const lateNow = new Date("2026-12-07T22:00:00.000Z"); // 01:00, 8 December
    const result = describeLastUsed("2026-12-07T20:30:00.000Z", lateNow);

    expect(result).toEqual({ kind: "yesterday", time: "23:30" });
  });

  it("falls back to the date after more than a day", () => {
    expect(describeLastUsed("2026-12-01T10:00:00.000Z", now)).toEqual({
      kind: "date",
      date: "1 дек",
    });
  });
});
