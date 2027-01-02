import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearPaymentSession,
  clearStoredPaymentOf,
  isLegacyEntryStale,
  isStoredDeclineDismissed,
  isStoredPaymentReportedPaid,
  markStoredDeclineDismissed,
  markStoredPaymentPaid,
  removeStaleLegacyPaymentSession,
  storePaymentIntent,
  storeWidgetOpened,
} from "@/app/(auth)/manage-subscription/utils/payment-utils";

const NOW = new Date("2030-01-01T12:00:00.000Z");
const FUTURE = "2030-01-01T12:30:00.000Z";
const PAST = "2030-01-01T11:00:00.000Z";
const INTENT_ID = "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44";

/** A `localStorage` that lives in a Map. */
const stubLocalStorage = (): Map<string, string> => {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });

  return entries;
};

describe("isLegacyEntryStale", () => {
  it.each([
    ["no expiry", null, true],
    ["an expiry that cannot be read", "soon", true],
    ["an expiry in the past", PAST, true],
    ["an expiry in the future", FUTURE, false],
  ])("for %s", (_label, expiresAt, expected) => {
    // Act and Assert
    expect(isLegacyEntryStale(expiresAt, NOW)).toBe(expected);
  });
});

describe("the stored payment", () => {
  let entries: Map<string, string>;

  beforeEach(() => {
    entries = stubLocalStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("leaves a legacy entry that is still live to the old tab", () => {
    // Arrange
    entries.set("payment_session_id", "ps_abc");
    entries.set("payment_expires_at", FUTURE);
    entries.set("payment_plan", "basic_monthly");

    // Act
    removeStaleLegacyPaymentSession(NOW);

    // Assert
    expect(entries.get("payment_session_id")).toBe("ps_abc");
    expect(entries.get("payment_expires_at")).toBe(FUTURE);
    expect(entries.get("payment_plan")).toBe("basic_monthly");
  });

  it.each([
    ["past", PAST],
    ["unparsable", "garbage"],
  ])("removes a legacy entry whose expiry is %s", (_label, expiresAt) => {
    // Arrange
    entries.set("payment_session_id", "ps_abc");
    entries.set("payment_expires_at", expiresAt);
    entries.set("payment_plan", "basic_monthly");

    // Act
    removeStaleLegacyPaymentSession(NOW);

    // Assert
    expect([...entries.keys()]).toEqual([]);
  });

  it("removes a legacy session id that has no expiry at all", () => {
    // Arrange
    entries.set("payment_session_id", "ps_abc");

    // Act
    removeStaleLegacyPaymentSession(NOW);

    // Assert
    expect(entries.size).toBe(0);
  });

  it("never touches the entry of a live intent while cleaning the legacy one", () => {
    // Arrange
    storePaymentIntent(INTENT_ID, FUTURE);
    entries.set("payment_session_id", "ps_abc");
    entries.set("payment_expires_at", PAST);

    // Act
    removeStaleLegacyPaymentSession(NOW);

    // Assert
    expect(entries.get("payment_intent_id")).toBe(INTENT_ID);
  });

  it("does not let a new intent inherit the widget flag of the previous one", () => {
    // Arrange
    storePaymentIntent(INTENT_ID, FUTURE);
    storeWidgetOpened();

    // Act
    storePaymentIntent("11111111-2222-4333-8444-555555555555", FUTURE);

    // Assert
    expect(entries.has("payment_widget_opened")).toBe(false);
  });

  it("clears the payment of an intent only while it is the stored one", () => {
    // Arrange
    storePaymentIntent(INTENT_ID, FUTURE);

    // Act
    clearStoredPaymentOf("11111111-2222-4333-8444-555555555555");
    const keptAfterOther = entries.get("payment_intent_id");
    clearStoredPaymentOf(INTENT_ID);

    // Assert
    expect(keptAfterOther).toBe(INTENT_ID);
    expect(entries.has("payment_intent_id")).toBe(false);
  });

  it("clears only the new keys, not the legacy ones", () => {
    // Arrange
    storePaymentIntent(INTENT_ID, FUTURE);
    entries.set("payment_session_id", "ps_abc");

    // Act
    clearPaymentSession();

    // Assert
    expect([...entries.keys()]).toEqual(["payment_session_id"]);
  });

  it("remembers the intent reported as paid until the payment is cleared", () => {
    // Arrange
    storePaymentIntent(INTENT_ID, FUTURE);

    // Act
    markStoredPaymentPaid(INTENT_ID);
    const isPaid = isStoredPaymentReportedPaid(INTENT_ID);
    clearPaymentSession();

    // Assert
    expect(isPaid).toBe(true);
    expect(isStoredPaymentReportedPaid(INTENT_ID)).toBe(false);
    expect(entries.size).toBe(0);
  });

  it("forgets a dismissed decline when the payment is cleared", () => {
    // Arrange
    storePaymentIntent(INTENT_ID, FUTURE);

    // Act
    markStoredDeclineDismissed(INTENT_ID);
    const isDismissed = isStoredDeclineDismissed(INTENT_ID);
    clearPaymentSession();

    // Assert
    expect(isDismissed).toBe(true);
    expect(isStoredDeclineDismissed(INTENT_ID)).toBe(false);
    expect(entries.size).toBe(0);
  });
});
