import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { trackMock } = vi.hoisted(() => ({ trackMock: vi.fn() }));

vi.mock("@/client/shared/analytics/analytics", () => ({ track: trackMock }));

import {
  getPollFailureCode,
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
    trackPollFailure("topup", null, "expired");

    expect(trackMock).toHaveBeenCalledWith("payment_failed", {
      kind: "topup",
      stage: "poll",
      failureCode: "expired",
    });
  });

  it("reports a success once per intent", () => {
    const status = {
      id: "intent-for-test-once",
      amount: { amountMinor: 99_900, currencyCode: "RUB" },
    };

    trackPaymentSucceeded("subscription", status);
    trackPaymentSucceeded("subscription", status);

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith("payment_succeeded", {
      kind: "subscription",
      amountMinor: 99_900,
      currencyCode: "RUB",
    });
  });

  it("does not throw for a status without an amount", () => {
    const statusWithoutAmount = {
      id: "intent-no-amount",
    } as unknown as Parameters<typeof trackPaymentSucceeded>[1];

    expect(() =>
      trackPaymentSucceeded("subscription", statusWithoutAmount)
    ).not.toThrow();
    expect(trackMock).not.toHaveBeenCalled();
  });

  it("does not throw when the tracker throws", () => {
    trackMock.mockImplementation(() => {
      throw new Error("sink");
    });

    expect(() => trackPollFailure("topup", null, "failed")).not.toThrow();
    expect(() => trackPaymentUnconfirmed("topup", "intent-x")).not.toThrow();
  });

  it("reports an unconfirmed payment once per intent", () => {
    trackPaymentUnconfirmed("subscription", "intent-u");
    trackPaymentUnconfirmed("subscription", "intent-u");

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith("payment_unconfirmed", {
      kind: "subscription",
    });
  });

  it("treats a closed widget as an abandonment", () => {
    trackWidgetFailure("topup", WIDGET_CANCELLED_REASON);

    expect(trackMock).toHaveBeenCalledWith("checkout_abandoned", {
      kind: "topup",
    });
  });

  it("reports any other widget failure without the reason", () => {
    trackWidgetFailure("subscription", "Insufficient funds");

    expect(trackMock).toHaveBeenCalledWith("payment_failed", {
      kind: "subscription",
      stage: "widget",
    });
  });
});
