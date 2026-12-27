import { describe, expect, it } from "vitest";

import {
  isPaidPeriodOver,
  parseCancelOutcome,
  pickCancelDoneKeys,
} from "@/app/account/subscription/_lib/cancel-texts";

const NOW = new Date("2026-03-15T12:00:00.000Z");
const PAST = new Date("2026-03-14T12:00:00.000Z");
const FUTURE = new Date("2026-03-16T12:00:00.000Z");

describe("isPaidPeriodOver", () => {
  it.each([
    { state: "past_due", periodEnd: PAST, expected: true },
    { state: "past_due", periodEnd: FUTURE, expected: false },
    { state: "active", periodEnd: PAST, expected: false },
  ])(
    "is $expected for $state ending $periodEnd",
    ({ state, periodEnd, expected }) => {
      // Act
      const isOver = isPaidPeriodOver({ state, periodEnd, now: NOW });

      // Assert
      expect(isOver).toBe(expected);
    }
  );
});

describe("parseCancelOutcome", () => {
  it.each([
    { body: { outcome: "closed" }, expected: "closed" },
    { body: { outcome: "scheduled" }, expected: "scheduled" },
    { body: { outcome: "other" }, expected: null },
    { body: { success: true }, expected: null },
    { body: null, expected: null },
  ])("reads $expected from $body", ({ body, expected }) => {
    // Act
    const outcome = parseCancelOutcome(body);

    // Assert
    expect(outcome).toBe(expected);
  });
});

describe("pickCancelDoneKeys", () => {
  it.each([
    {
      input: {
        outcome: "closed",
        isPeriodOver: false,
        isRenewalOverdue: false,
        hasTopup: true,
      },
      expected: { bodyKey: "doneBodyEnded", fineKey: "doneFineEnded" },
    },
    {
      input: {
        outcome: "closed",
        isPeriodOver: true,
        isRenewalOverdue: false,
        hasTopup: false,
      },
      expected: { bodyKey: "doneBodyEndedNoTopup", fineKey: "doneFineEnded" },
    },
    {
      input: {
        outcome: "scheduled",
        isPeriodOver: false,
        isRenewalOverdue: false,
        hasTopup: true,
      },
      expected: { bodyKey: "doneBody", fineKey: "doneFine" },
    },
    {
      input: {
        outcome: "scheduled",
        isPeriodOver: false,
        isRenewalOverdue: false,
        hasTopup: false,
      },
      expected: { bodyKey: "doneBodyNoTopup", fineKey: "doneFine" },
    },
    {
      input: {
        outcome: "scheduled",
        isPeriodOver: true,
        isRenewalOverdue: false,
        hasTopup: true,
      },
      expected: {
        bodyKey: "doneBodyScheduledLate",
        fineKey: "doneFineScheduledLate",
      },
    },
    {
      input: {
        outcome: null,
        isPeriodOver: true,
        isRenewalOverdue: false,
        hasTopup: true,
      },
      expected: { bodyKey: "doneBodyEnded", fineKey: "doneFineEnded" },
    },
    {
      input: {
        outcome: null,
        isPeriodOver: false,
        isRenewalOverdue: false,
        hasTopup: true,
      },
      expected: { bodyKey: "doneBody", fineKey: "doneFine" },
    },
  ] as const)("picks $expected.bodyKey for $input", ({ input, expected }) => {
    // Act
    const keys = pickCancelDoneKeys(input);

    // Assert
    expect(keys).toEqual(expected);
  });
});
