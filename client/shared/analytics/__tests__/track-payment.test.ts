import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { trackMock } = vi.hoisted(() => ({ trackMock: vi.fn() }));

vi.mock("@/client/shared/analytics/analytics", () => ({ track: trackMock }));

import {
  getPollFailureCode,
  trackCheckoutAbandoned,
  trackCheckoutStarted,
  trackCheckoutWidgetOpened,
  trackPaymentSucceeded,
  trackPaymentUnconfirmed,
  trackPollFailure,
  trackWidgetFailure,
  WIDGET_CANCELLED_REASON,
} from "../track-payment";

const createStorage = () => {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
  };
};

describe("getPollFailureCode", () => {
  it("keeps an identifier failure code", () => {
    expect(getPollFailureCode("amount_mismatch", "failed")).toBe(
      "amount_mismatch"
    );
  });

  it("falls back to the outcome for null or free text", () => {
    expect(getPollFailureCode(null, "expired")).toBe("expired");
    expect(getPollFailureCode("Card declined!", "failed")).toBe("failed");
  });
});

describe("payment tracking", () => {
  beforeEach(() => {
    trackMock.mockReset();
    vi.stubGlobal("window", {
      sessionStorage: createStorage(),
      localStorage: createStorage(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a poll failure with a code and stage", () => {
    trackPollFailure("topup", null, "expired", "account");

    expect(trackMock).toHaveBeenCalledWith("payment_failed", {
      kind: "topup",
      source: "account",
      stage: "poll",
      failureCode: "expired",
    });
  });

  it("reports a success once per intent", () => {
    const status = {
      id: "intent-for-test-once",
      amount: { amountMinor: 99_900, currencyCode: "RUB" },
    };

    trackPaymentSucceeded("subscription", status, "paywall");
    trackPaymentSucceeded("subscription", status, "paywall");

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith("payment_succeeded", {
      kind: "subscription",
      source: "paywall",
      amountMinor: 99_900,
      currencyCode: "RUB",
    });
  });

  it("does not throw for a status without an amount", () => {
    const statusWithoutAmount = {
      id: "intent-no-amount",
    } as unknown as Parameters<typeof trackPaymentSucceeded>[1];

    expect(() =>
      trackPaymentSucceeded("subscription", statusWithoutAmount, "paywall")
    ).not.toThrow();
    expect(trackMock).not.toHaveBeenCalled();
  });

  it("does not throw when the tracker throws", () => {
    trackMock.mockImplementation(() => {
      throw new Error("sink");
    });

    expect(() =>
      trackPollFailure("topup", null, "failed", "account")
    ).not.toThrow();
    expect(() =>
      trackPaymentUnconfirmed("topup", "intent-x", "account")
    ).not.toThrow();
  });

  it("reports an unconfirmed payment once per intent", () => {
    trackPaymentUnconfirmed("subscription", "intent-u", "purchase_page");
    trackPaymentUnconfirmed("subscription", "intent-u", "purchase_page");

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith("payment_unconfirmed", {
      kind: "subscription",
      source: "purchase_page",
    });
  });

  it("treats a closed widget as an abandonment", () => {
    trackWidgetFailure("topup", WIDGET_CANCELLED_REASON, "account");

    expect(trackMock).toHaveBeenCalledWith("checkout_abandoned", {
      kind: "topup",
      source: "account",
    });
  });

  it("reports any other widget failure without the reason", () => {
    trackWidgetFailure("subscription", "Insufficient funds", "paywall");

    expect(trackMock).toHaveBeenCalledWith("payment_failed", {
      kind: "subscription",
      source: "paywall",
      stage: "widget",
    });
  });
});

describe("checkout tracking", () => {
  beforeEach(() => {
    trackMock.mockReset();
  });

  it("names the source of every step of a checkout", () => {
    trackCheckoutStarted("topup", "paywall", { amountMinor: 50_000 });
    trackCheckoutWidgetOpened("topup", "paywall");
    trackCheckoutAbandoned("topup", "paywall");

    expect(trackMock.mock.calls).toEqual([
      [
        "checkout_started",
        { kind: "topup", source: "paywall", amountMinor: 50_000 },
      ],
      ["checkout_widget_opened", { kind: "topup", source: "paywall" }],
      ["checkout_abandoned", { kind: "topup", source: "paywall" }],
    ]);
  });
});
