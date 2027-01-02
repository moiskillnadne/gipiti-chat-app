import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStoredTopupOf,
  decideTopupRecovery,
  getStoredTopup,
  isTopupMuted,
  muteStoredTopupOf,
  parseStoredTopup,
  storeTopup,
  TOPUP_RECOVERY_GRACE_MS,
} from "../top-up-recovery";

const INTENT_ID = "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44";
const OTHER_INTENT_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const EXPIRES_AT = "2030-01-01T12:30:00.000Z";
const ENTRY = { intentId: INTENT_ID, expiresAt: EXPIRES_AT, amountMajor: 1000 };
const EXPIRY_MS = new Date(EXPIRES_AT).getTime();

const stubLocalStorage = (): Map<string, string> => {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });

  return entries;
};

describe("parseStoredTopup", () => {
  const valid = { intentId: INTENT_ID, expiresAt: EXPIRES_AT, amount: "1000" };

  it("reads a well-formed entry", () => {
    expect(parseStoredTopup(valid)).toEqual(ENTRY);
  });

  it.each([
    ["no intent id", { ...valid, intentId: null }],
    ["an intent id that is not a UUID", { ...valid, intentId: "abc" }],
    ["no expiry", { ...valid, expiresAt: null }],
    ["an expiry that cannot be read", { ...valid, expiresAt: "soon" }],
    ["no amount", { ...valid, amount: null }],
    ["an amount that is not a number", { ...valid, amount: "lots" }],
    ["a zero amount", { ...valid, amount: "0" }],
    ["a negative amount", { ...valid, amount: "-5" }],
    ["an infinite amount", { ...valid, amount: "Infinity" }],
  ])("returns null for %s", (_label, raw) => {
    expect(parseStoredTopup(raw)).toBeNull();
  });
});

describe("decideTopupRecovery", () => {
  it("ignores nothing stored", () => {
    expect(
      decideTopupRecovery({ stored: null, now: new Date(EXPIRY_MS) })
    ).toEqual({ action: "ignore" });
  });

  it("follows a live entry", () => {
    expect(
      decideTopupRecovery({ stored: ENTRY, now: new Date(EXPIRY_MS - 1000) })
    ).toEqual({ action: "follow", entry: ENTRY });
  });

  it("still follows an expired entry inside the grace", () => {
    const now = new Date(EXPIRY_MS + TOPUP_RECOVERY_GRACE_MS);

    expect(decideTopupRecovery({ stored: ENTRY, now }).action).toBe("follow");
  });

  it("discards an entry past the grace", () => {
    const now = new Date(EXPIRY_MS + TOPUP_RECOVERY_GRACE_MS + 1);

    expect(decideTopupRecovery({ stored: ENTRY, now })).toEqual({
      action: "discard",
    });
  });
});

describe("the stored top-up", () => {
  beforeEach(() => {
    stubLocalStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips through storage", () => {
    storeTopup(ENTRY);

    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("clears the entry of the same intent", () => {
    storeTopup(ENTRY);

    clearStoredTopupOf(INTENT_ID);

    expect(getStoredTopup()).toBeNull();
  });

  it("leaves the entry of another intent alone", () => {
    storeTopup(ENTRY);

    clearStoredTopupOf(OTHER_INTENT_ID);

    expect(getStoredTopup()).toEqual(ENTRY);
  });
});

describe("a localStorage that throws", () => {
  beforeEach(() => {
    const fail = (): never => {
      throw new Error("denied");
    };
    vi.stubGlobal("localStorage", {
      getItem: fail,
      setItem: fail,
      removeItem: fail,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads as nothing stored", () => {
    expect(getStoredTopup()).toBeNull();
  });

  it("does not throw on store or clear", () => {
    expect(() => storeTopup(ENTRY)).not.toThrow();
    expect(() => clearStoredTopupOf(INTENT_ID)).not.toThrow();
  });
});

describe("muting the reminder", () => {
  beforeEach(() => {
    stubLocalStorage();
    storeTopup(ENTRY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mutes the stored payment and keeps its entry", () => {
    muteStoredTopupOf(INTENT_ID);

    expect(isTopupMuted(INTENT_ID)).toBe(true);
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("does nothing for a payment that is not the stored one", () => {
    muteStoredTopupOf(OTHER_INTENT_ID);

    expect(isTopupMuted(OTHER_INTENT_ID)).toBe(false);
    expect(isTopupMuted(INTENT_ID)).toBe(false);
  });

  it("is forgotten when a payment is stored again or cleared", () => {
    muteStoredTopupOf(INTENT_ID);
    storeTopup(ENTRY);
    expect(isTopupMuted(INTENT_ID)).toBe(false);

    muteStoredTopupOf(INTENT_ID);
    clearStoredTopupOf(INTENT_ID);
    expect(isTopupMuted(INTENT_ID)).toBe(false);
  });
});
