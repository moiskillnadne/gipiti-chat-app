import { describe, expect, it } from "vitest";
import {
  initialPaymentState,
  type PaymentPhase,
} from "@/app/(auth)/manage-subscription/hooks/payment-reducer";
import { derivePaywallView, type PaywallViewInput } from "../paywall-view";

const input = (
  overrides: Partial<PaywallViewInput> = {}
): PaywallViewInput => ({
  level: "offer",
  subscription: initialPaymentState,
  success: null,
  topup: { name: "amount", isSubmitting: false },
  topupError: null,
  priceMinor: 99_900,
  topupToMinor: (amountMajor) => amountMajor * 100,
  stored: null,
  ...overrides,
});

const subscription = (phase: PaymentPhase) => ({
  ...initialPaymentState,
  phase,
});

const stored = {
  intentId: "intent",
  kind: "topup",
  isChecking: false,
  hasRechecked: false,
} as const;

describe("the screen of the window", () => {
  it("is the level while nothing is being paid", () => {
    expect(derivePaywallView(input()).name).toBe("offer");
    expect(derivePaywallView(input({ level: "topup" })).name).toBe("topup");
  });

  it("keeps the offer while the payment is being created", () => {
    expect(
      derivePaywallView(input({ subscription: subscription("creating") }))
    ).toMatchObject({ name: "offer", isSubmitting: true });
  });

  it("shows why a subscription could not be created", () => {
    const failed = { ...subscription("create_failed"), error: "Ошибка" };

    expect(derivePaywallView(input({ subscription: failed }))).toMatchObject({
      name: "offer",
      error: "Ошибка",
    });
  });

  it.each([
    ["waiting", "processing"],
    // The facts of the success have not arrived yet.
    ["succeeded", "processing"],
    ["declined", "declined"],
    ["unconfirmed", "unconfirmed"],
  ] as const)("shows a %s subscription as %s", (phase, name) => {
    expect(
      derivePaywallView(input({ subscription: subscription(phase) })).name
    ).toBe(name);
  });

  it("shows the success once its facts are known", () => {
    const success = {
      kind: "subscription",
      amountMinor: 99_900,
      balanceMinor: 101_740,
      nextChargeAt: "2027-02-02T00:00:00.000Z",
    } as const;

    expect(
      derivePaywallView(
        input({ subscription: subscription("succeeded"), success })
      )
    ).toEqual({ name: "success", ...success });
  });

  it("shows a top-up's amount in minor units", () => {
    const topup = {
      name: "processing",
      intentId: "intent",
      amountMajor: 500,
    } as const;

    expect(derivePaywallView(input({ topup }))).toMatchObject({
      name: "processing",
      kind: "topup",
      amountMinor: 50_000,
    });
  });

  it("shows an unconfirmed payment of before a reload, not a pay button", () => {
    expect(derivePaywallView(input({ stored })).name).toBe("unconfirmed");
  });

  it("puts a payment under way before the one of before a reload", () => {
    expect(
      derivePaywallView(
        input({ stored, subscription: subscription("waiting") })
      ).name
    ).toBe("processing");
  });
});
