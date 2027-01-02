import { afterEach, describe, expect, it, vi } from "vitest";

import { isDeliveryAllowed } from "@/server/modules/lifecycle-emails/delivery-mode";
import {
  isTipRetryTime,
  moscowDaysSince,
} from "@/server/modules/lifecycle-emails/moscow-time";

vi.mock("@/server/env", () => ({ isProductionDeployment: false }));

const moscow = (value: string): Date => new Date(`${value}+03:00`);

describe("Moscow time of the letters", () => {
  it("counts calendar days, not periods of 24 hours", () => {
    const sentAt = moscow("2027-03-17T11:05:00");

    expect(moscowDaysSince(sentAt, moscow("2027-03-20T11:00:00"))).toBe(3);
    expect(moscowDaysSince(sentAt, moscow("2027-03-18T00:00:00"))).toBe(1);
    expect(moscowDaysSince(sentAt, moscow("2027-03-17T23:59:59"))).toBe(0);
  });

  it.each([
    ["the next morning", "2027-03-18T11:30:00", true],
    ["the same afternoon", "2027-03-17T19:59:00", true],
    ["the same day from 20:00", "2027-03-17T20:00:00", false],
    ["the next afternoon", "2027-03-18T12:00:00", false],
    ["the next early morning", "2027-03-18T10:59:00", false],
  ])("retries a tip last tried at 11:05 %s: %s", (_name, now, expected) => {
    const lastTriedAt = moscow("2027-03-17T11:05:00");

    expect(isTipRetryTime(lastTriedAt, moscow(now))).toBe(expected);
  });
});

describe("isDeliveryAllowed outside production", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["http://127.0.0.1:4599", true],
    ["http://localhost:4599", true],
    ["https://api.resend.com", false],
    ["https://localhost.example.test", false],
    ["", false],
  ])("with RESEND_BASE_URL %j: %s", (baseUrl, expected) => {
    vi.stubEnv("RESEND_BASE_URL", baseUrl);

    expect(isDeliveryAllowed()).toBe(expected);
  });
});
