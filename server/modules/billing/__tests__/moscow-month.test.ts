import { describe, expect, it } from "vitest";

import {
  parseMoscowMonth,
  startOfMoscowMonth,
  toMoscowMonth,
} from "../moscow-month";

describe("startOfMoscowMonth", () => {
  it("starts the month at 00:00 Moscow time, which is 21:00 UTC the day before", () => {
    const start = startOfMoscowMonth(new Date("2026-12-08T10:00:00Z"));

    expect(start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
  });

  it("counts 21:30 UTC on the last day as the next month in Moscow", () => {
    const start = startOfMoscowMonth(new Date("2026-11-30T21:30:00Z"));

    expect(start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
  });

  it("counts one second before the Moscow midnight as the previous month", () => {
    const start = startOfMoscowMonth(new Date("2026-11-30T20:59:59Z"));

    expect(start.toISOString()).toBe("2026-10-31T21:00:00.000Z");
  });

  it("returns the boundary instant itself for a time exactly at the start", () => {
    const start = startOfMoscowMonth(new Date("2026-11-30T21:00:00Z"));

    expect(start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
  });

  it("crosses the year boundary into January", () => {
    const start = startOfMoscowMonth(new Date("2026-12-31T22:00:00Z"));

    expect(start.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });

  it("keeps the last moments of December in December", () => {
    const start = startOfMoscowMonth(new Date("2026-12-31T20:59:59Z"));

    expect(start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
  });

  it("goes back across the year boundary for the end of December in UTC", () => {
    const start = startOfMoscowMonth(new Date("2027-01-15T12:00:00Z"));

    expect(start.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });

  it("handles a leap day (23:00 on 29 February in Moscow)", () => {
    const start = startOfMoscowMonth(new Date("2028-02-29T20:00:00Z"));

    expect(start.toISOString()).toBe("2028-01-31T21:00:00.000Z");
  });
});

describe("toMoscowMonth", () => {
  it.each([
    ["2026-11-30T20:59:59.999Z", "2026-11"],
    ["2026-11-30T21:00:00.000Z", "2026-12"],
    ["2026-12-31T20:59:59.999Z", "2026-12"],
    ["2026-12-31T21:00:00.000Z", "2027-01"],
  ])("puts %s into %s", (instant, month) => {
    expect(toMoscowMonth(new Date(instant))).toBe(month);
  });
});

describe("parseMoscowMonth", () => {
  it("gives a half-open range from Moscow midnight to Moscow midnight", () => {
    expect(parseMoscowMonth("2026-03")).toEqual({
      from: new Date("2026-02-28T21:00:00.000Z"),
      to: new Date("2026-03-31T21:00:00.000Z"),
    });
  });

  it("ends December where January of the next year starts", () => {
    const december = parseMoscowMonth("2026-12");
    const january = parseMoscowMonth("2027-01");

    expect(december?.to).toEqual(new Date("2026-12-31T21:00:00.000Z"));
    expect(january?.from).toEqual(december?.to);
  });

  it.each([
    "2026-00",
    "2026-13",
    "2026-1",
    "26-01",
    "1999-12",
    "2100-01",
    "2026-01-01",
    " 2026-01",
    "",
  ])("refuses %j", (month) => {
    expect(parseMoscowMonth(month)).toBeNull();
  });
});
