import { describe, expect, it, vi } from "vitest";

import { buildDiscountSchedule } from "@/server/modules/subscription/discount/get-discount-offer";

vi.mock("@/server/db/connection", () => ({ db: {} }));

/** Local noon, as the arithmetic is local: no clock change can move a date. */
const at = (day: string): Date => {
  const [year, month, date] = day.split("-").map(Number);

  return new Date(year, month - 1, date, 12);
};

describe("buildDiscountSchedule", () => {
  it.each([
    ["2027-01-31", ["2027-01-31", "2027-02-28", "2027-03-31"], "2027-04-30"],
    ["2027-01-29", ["2027-01-29", "2027-02-28", "2027-03-29"], "2027-04-29"],
  ])("ends a short month on its last day from %s", (first, charges, full) => {
    const schedule = buildDiscountSchedule({
      firstCharge: at(first),
      billingPeriod: "monthly",
      billingPeriodCount: 1,
      chargeCount: 3,
    });

    expect(schedule).toEqual({
      chargeDates: charges.map(at),
      fullPriceDate: at(full),
    });
  });
});
