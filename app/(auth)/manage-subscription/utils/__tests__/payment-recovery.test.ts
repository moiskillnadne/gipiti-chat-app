import { describe, expect, it } from "vitest";

import {
  decideRecovery,
  decideStoredStatus,
  getPaymentFailureTextKey,
  readPaymentStatus,
} from "@/app/(auth)/manage-subscription/utils/payment-recovery";
import {
  parseStoredPaymentIntent,
  type StoredPaymentIntent,
} from "@/app/(auth)/manage-subscription/utils/payment-utils";

const INTENT_ID = "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44";
const OTHER_INTENT_ID = "11111111-2222-4333-8444-555555555555";
const NOW = new Date("2030-01-01T12:00:00.000Z");
const FUTURE = "2030-01-01T12:30:00.000Z";
const PAST = "2030-01-01T11:00:00.000Z";

const stored = (
  overrides: Partial<StoredPaymentIntent> = {}
): StoredPaymentIntent => ({
  intentId: INTENT_ID,
  expiresAt: FUTURE,
  widgetOpenedAt: "2030-01-01T12:01:00.000Z",
  ...overrides,
});

describe("parseStoredPaymentIntent", () => {
  it("reads a well-formed entry", () => {
    // Act
    const result = parseStoredPaymentIntent({
      intentId: INTENT_ID,
      expiresAt: FUTURE,
      widgetOpenedAt: null,
    });

    // Assert
    expect(result).toEqual({
      intentId: INTENT_ID,
      expiresAt: FUTURE,
      widgetOpenedAt: null,
    });
  });

  it.each([
    ["nothing stored", null, null],
    [
      "an id that is not a uuid (the legacy session id shape)",
      "ps_abc123",
      FUTURE,
    ],
    ["an id without an expiry", INTENT_ID, null],
    ["an expiry that is not a date", INTENT_ID, "tomorrow"],
  ])("ignores %s", (_label, intentId, expiresAt) => {
    // Act
    const result = parseStoredPaymentIntent({
      intentId,
      expiresAt,
      widgetOpenedAt: null,
    });

    // Assert
    expect(result).toBeNull();
  });
});

describe("decideRecovery", () => {
  it("resumes a stored payment whose widget was opened", () => {
    // Act
    const decision = decideRecovery({ search: "", stored: stored(), now: NOW });

    // Assert
    expect(decision).toEqual({ action: "resume", intent: stored() });
  });

  it("resumes when the return URL names the stored intent", () => {
    // Act
    const decision = decideRecovery({
      search: `?intentId=${INTENT_ID}`,
      stored: stored(),
      now: NOW,
    });

    // Assert
    expect(decision.action).toBe("resume");
  });

  it("ignores a URL in the old shape, even with a valid stored payment", () => {
    // Act
    const decision = decideRecovery({
      search: "?sessionId=ps_0123456789abcdef",
      stored: stored(),
      now: NOW,
    });

    // Assert
    expect(decision).toEqual({ action: "ignore" });
  });

  it("ignores a return URL for an intent this browser did not store", () => {
    // Act
    const decision = decideRecovery({
      search: `?intentId=${OTHER_INTENT_ID}`,
      stored: stored(),
      now: NOW,
    });

    // Assert
    expect(decision).toEqual({ action: "ignore" });
  });

  it("ignores a return URL when nothing is stored", () => {
    // Act
    const decision = decideRecovery({
      search: `?intentId=${INTENT_ID}`,
      stored: null,
      now: NOW,
    });

    // Assert
    expect(decision).toEqual({ action: "ignore" });
  });

  it("discards an expired payment", () => {
    // Act
    const decision = decideRecovery({
      search: "",
      stored: stored({ expiresAt: PAST }),
      now: NOW,
    });

    // Assert
    expect(decision).toEqual({ action: "discard" });
  });

  it("ignores a payment whose widget never opened", () => {
    // Act
    const decision = decideRecovery({
      search: "",
      stored: stored({ widgetOpenedAt: null }),
      now: NOW,
    });

    // Assert
    expect(decision).toEqual({ action: "ignore" });
  });
});

describe("readPaymentStatus", () => {
  it.each(["pending", "processing", "succeeded", "failed", "expired"])(
    "knows %s",
    (status) => {
      // Act and Assert
      expect(readPaymentStatus(status)).toBe(status);
    }
  );

  it("gives null for a status a newer server may send", () => {
    // Act and Assert
    expect(readPaymentStatus("refunded")).toBeNull();
  });
});

describe("getPaymentFailureTextKey", () => {
  it.each([
    ["declined", "failure.declined"],
    ["amount_mismatch", "failure.amountMismatch"],
    ["unknown", "error"],
    ["something_new", "error"],
    [null, "error"],
  ])("maps %s to %s", (code, expectedKey) => {
    // Act and Assert
    expect(getPaymentFailureTextKey(code)).toBe(expectedKey);
  });
});

describe("decideStoredStatus", () => {
  it.each([
    ["pending", "mount", "wait"],
    ["pending", "visibility", "wait"],
    ["failed", "mount", "report_declined"],
    ["failed", "visibility", "wait"],
    ["succeeded", "mount", "follow"],
    ["expired", "visibility", "follow"],
  ] as const)("for %s on %s is %s", (status, trigger, expected) => {
    // Act and Assert
    expect(decideStoredStatus(status, trigger)).toBe(expected);
  });

  it.each([
    ["pending", "mount", "follow"],
    ["failed", "mount", "follow"],
    ["pending", "visibility", "wait"],
    ["failed", "visibility", "wait"],
  ] as const)("for a paid %s on %s is %s", (status, trigger, expected) => {
    // Act and Assert
    expect(
      decideStoredStatus(status, trigger, {
        isReportedPaid: true,
        isDeclineDismissed: true,
      })
    ).toBe(expected);
  });

  it.each(["pending", "failed"])(
    "follows a paid %s when the tab returns to a declined screen",
    (status) => {
      // Act and Assert
      expect(
        decideStoredStatus(status, "visibility", {
          isReportedPaid: true,
          isShowingDeclined: true,
        })
      ).toBe("follow");
    }
  );

  it("does not follow an unpaid payment for a declined screen", () => {
    // Act and Assert
    expect(
      decideStoredStatus("failed", "visibility", { isShowingDeclined: true })
    ).toBe("wait");
  });

  it("does not report a dismissed decline again", () => {
    // Act and Assert
    expect(
      decideStoredStatus("failed", "mount", { isDeclineDismissed: true })
    ).toBe("wait");
  });
});
