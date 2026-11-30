import { describe, expect, it } from "vitest";

import type { PaymentIntent } from "@/server/db/schema";
import { decideReplay } from "@/server/modules/payments/decide-replay";
import type { PaymentIntentWithPlan } from "@/server/modules/payments/queries/payment-intent-with-plan";

const NOW = new Date("2026-03-04T05:00:00.000Z");
const IN_THE_FUTURE = new Date("2026-03-04T05:20:00.000Z");
const IN_THE_PAST = new Date("2026-03-04T04:59:00.000Z");

const existingIntent = (
  overrides: Partial<PaymentIntent> = {},
  planCode: string | null = null
): PaymentIntentWithPlan => ({
  intent: {
    id: "intent-1",
    sessionId: "tu_abc",
    userId: "user-1",
    kind: "topup",
    subscriptionId: null,
    currencyCode: "RUB",
    amount: 75_000,
    status: "pending",
    externalTransactionId: null,
    externalSubscriptionId: null,
    failureReason: null,
    idempotencyKey: "0123456789abcdef0123",
    metadata: null,
    expiresAt: IN_THE_FUTURE,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  },
  plan: planCode
    ? {
        code: planCode,
        displayName: null,
        billingPeriod: "monthly",
        billingPeriodCount: 1,
      }
    : null,
});

describe("decideReplay", () => {
  it("replays a payable top-up with the same amount", () => {
    // Act
    const decision = decideReplay({
      existing: existingIntent(),
      request: { kind: "topup", amountMinor: 75_000 },
      now: NOW,
    });

    // Assert
    expect(decision).toBe("replay");
  });

  it("replays a payable subscription with the same plan", () => {
    // Arrange
    const existing = existingIntent({ kind: "subscription" }, "basic_monthly");

    // Act
    const decision = decideReplay({
      existing,
      request: { kind: "subscription", planCode: "basic_monthly" },
      now: NOW,
    });

    // Assert
    expect(decision).toBe("replay");
  });

  it.each([
    [
      "another amount",
      existingIntent(),
      { kind: "topup", amountMinor: 50_000 } as const,
    ],
    [
      "another kind",
      existingIntent(),
      { kind: "subscription", planCode: "basic_monthly" } as const,
    ],
    [
      "another plan",
      existingIntent({ kind: "subscription" }, "basic_monthly"),
      { kind: "subscription", planCode: "pro_monthly" } as const,
    ],
  ])("refuses a key reused with %s", (_name, existing, request) => {
    // Act
    const decision = decideReplay({ existing, request, now: NOW });

    // Assert
    expect(decision).toBe("mismatch");
  });

  it.each([
    ["succeeded", { status: "succeeded" as const }],
    ["failed", { status: "failed" as const }],
    ["stored expired", { status: "expired" as const }],
    ["pending past its deadline", { expiresAt: IN_THE_PAST }],
    ["processing", { status: "processing" as const }],
  ])("calls an intent that is %s spent", (_name, overrides) => {
    // Act
    const decision = decideReplay({
      existing: existingIntent(overrides),
      request: { kind: "topup", amountMinor: 75_000 },
      now: NOW,
    });

    // Assert
    expect(decision).toBe("spent");
  });

  it("replays an intent made 119 seconds ago and calls one made 121 seconds ago spent", () => {
    // Arrange
    const existing = existingIntent();
    const request = { kind: "topup", amountMinor: 75_000 } as const;

    // Act
    const justInside = decideReplay({
      existing,
      request,
      now: new Date(NOW.getTime() + 119 * 1000),
    });
    const justOutside = decideReplay({
      existing,
      request,
      now: new Date(NOW.getTime() + 121 * 1000),
    });

    // Assert
    expect(justInside).toBe("replay");
    expect(justOutside).toBe("spent");
  });

  it("reports a mismatch before a spent intent", () => {
    // Act
    const decision = decideReplay({
      existing: existingIntent({ status: "succeeded" }),
      request: { kind: "topup", amountMinor: 50_000 },
      now: NOW,
    });

    // Assert
    expect(decision).toBe("mismatch");
  });
});
