import { afterEach, describe, expect, it, vi } from "vitest";
import { createPaywallMemoryStore } from "../paywall-memory";
import {
  clearPaymentMarker,
  readPaymentMarker,
  writePaymentMarker,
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
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is kept until it expires or is cleared", () => {
    vi.stubGlobal("window", { localStorage: createStorage() });
    const marker = { kind: "topup", expiresAt: 1000 } as const;

    writePaymentMarker("first", marker);

    expect(readPaymentMarker("first", 999)).toEqual(marker);
    expect(readPaymentMarker("first", 1000)).toBeNull();
    clearPaymentMarker("first");
    expect(readPaymentMarker("first", 999)).toBeNull();
  });

  it("is nothing when the storage is blocked", () => {
    vi.stubGlobal("window", {});

    writePaymentMarker("first", { kind: "topup", expiresAt: 1000 });

    expect(readPaymentMarker("first", 1)).toBeNull();
  });
});
