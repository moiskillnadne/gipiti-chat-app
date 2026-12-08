import { describe, expect, it } from "vitest";

import { startOfMoscowMonth } from "../moscow-month";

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
