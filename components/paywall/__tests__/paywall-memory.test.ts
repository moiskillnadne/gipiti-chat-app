import { afterEach, describe, expect, it, vi } from "vitest";
import { createPaywallMemoryStore } from "../paywall-memory";
import {
  clearPaymentMarker,
  dropSettledHold,
  findReleasedHold,
  holdPayment,
  markPaymentStarted,
  PAYMENT_MARKER_LIFETIME_MS,
  readHeldValue,
  readPaymentMarker,
} from "../paywall-payment-marker";
import { EMPTY_PAYWALL_MEMORY } from "../paywall-rules";

const shown = { ...EMPTY_PAYWALL_MEMORY, showCount: 2, lastShownAt: 5 };

const createStorage = (): Storage => {
  const items = new Map<string, string>();

  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
    removeItem: (key: string) => {
      items.delete(key);
    },
  } as Storage;
};

const blocked = (): never => {
  throw new Error("SecurityError");
};

describe("the memory of the windows", () => {
  it("keeps each account's own, across stores", () => {
    const storage = createStorage();
    createPaywallMemoryStore(() => storage).write("first", shown);

    const store = createPaywallMemoryStore(() => storage);

    expect(store.read("first")).toEqual(shown);
    expect(store.read("second")).toEqual(EMPTY_PAYWALL_MEMORY);
  });

  it("falls back to the tab's memory when the storage is blocked", () => {
    const store = createPaywallMemoryStore(blocked);

    store.write("first", shown);

    expect(store.read("first")).toEqual(shown);
  });

  it("does not trust a storage it could not write to", () => {
    const storage = createStorage();
    storage.setItem(
      "gipiti:paywall:first",
      JSON.stringify(EMPTY_PAYWALL_MEMORY)
    );
    const store = createPaywallMemoryStore(() => ({
      getItem: storage.getItem,
      setItem: blocked,
    }));

    store.write("first", shown);

    expect(store.read("first")).toEqual(shown);
  });

  it.each(["not json", "null", "{}", '{"epoch":1}'])(
    "reads %s as nothing kept",
    (raw) => {
      const storage = createStorage();
      storage.setItem("gipiti:paywall:first", raw);

      const store = createPaywallMemoryStore(() => storage);

      expect(store.read("first")).toEqual(EMPTY_PAYWALL_MEMORY);
    }
  );
});

describe("the marker of a payment", () => {
  const now = Date.now();
  const expiresAt = now + PAYMENT_MARKER_LIFETIME_MS;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubStorage = (): void => {
    vi.stubGlobal("window", { localStorage: createStorage() });
  };

  it("is kept until it expires or is cleared", () => {
    stubStorage();

    markPaymentStarted("first", "topup", now);

    expect(readPaymentMarker("first", expiresAt - 1)).toEqual({
      kind: "topup",
      expiresAt,
    });
    expect(readPaymentMarker("first", expiresAt)).toBeNull();
    clearPaymentMarker("first");
    expect(readPaymentMarker("first", now)).toBeNull();
  });

  it("holds a reported payment against a new checkout and a stray clear", () => {
    stubStorage();
    holdPayment("first", "subscription", "reported", now);

    markPaymentStarted("first", "topup", now + 1);
    clearPaymentMarker("first");
    clearPaymentMarker("first", "another");

    expect(readPaymentMarker("first", now + 1)?.intentId).toBe("reported");
    clearPaymentMarker("first", "reported");
    expect(readPaymentMarker("first", now + 1)).toBeNull();
  });

  it("does not live longer for being shown again", () => {
    stubStorage();
    holdPayment("first", "topup", "reported", now);

    holdPayment("first", "topup", "reported", now + 1000);

    expect(readPaymentMarker("first", now + 1000)?.expiresAt).toBe(expiresAt);
  });

  it("is nothing when the storage is blocked", () => {
    vi.stubGlobal("window", {});

    markPaymentStarted("first", "topup", now);

    expect(readPaymentMarker("first", now)).toBeNull();
  });
});

describe("a marker value from another tab", () => {
  it("names the payment it holds", () => {
    const marker = { kind: "topup", expiresAt: 1, intentId: "reported" };

    expect(readHeldValue(JSON.stringify(marker))).toEqual({
      intentId: "reported",
      kind: "topup",
    });
  });

  it("holds nothing when it only says a checkout began, is gone or broken", () => {
    const started = { kind: "topup", expiresAt: 1 };

    expect(readHeldValue(JSON.stringify(started))).toBeNull();
    expect(readHeldValue(null)).toBeNull();
    expect(readHeldValue("{")).toBeNull();
  });
});

describe("a hold a tab was showing", () => {
  const shownHold = { intentId: "reported", kind: "topup" } as const;

  it("is released once the marker holds it no longer", () => {
    expect(findReleasedHold(shownHold, undefined)).toBe(shownHold);
    expect(findReleasedHold(shownHold, "another")).toBe(shownHold);
  });

  it("is not while the marker holds it, or when none was shown", () => {
    expect(findReleasedHold(shownHold, "reported")).toBeNull();
    expect(findReleasedHold(null, undefined)).toBeNull();
  });

  it("is no longer unanswered once that payment has settled", () => {
    expect(dropSettledHold(shownHold, "reported")).toBeNull();
    expect(dropSettledHold(shownHold, "another")).toBe(shownHold);
    expect(dropSettledHold(shownHold, undefined)).toBe(shownHold);
  });
});
