import { afterEach, describe, expect, it, vi } from "vitest";
import { createPaywallMemoryStore } from "../paywall-memory";
import {
  clearPaymentMarker,
  holdPayment,
  isHeldMarkerValue,
  markPaymentStarted,
  PAYMENT_MARKER_LIFETIME_MS,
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
  it("is held once it names the reported intent", () => {
    const marker = { kind: "topup", expiresAt: 1, intentId: "reported" };

    expect(isHeldMarkerValue(JSON.stringify(marker))).toBe(true);
  });

  it("holds nothing when it only says a checkout began, is gone or broken", () => {
    const started = { kind: "topup", expiresAt: 1 };

    expect(isHeldMarkerValue(JSON.stringify(started))).toBe(false);
    expect(isHeldMarkerValue(null)).toBe(false);
    expect(isHeldMarkerValue("{")).toBe(false);
  });
});
