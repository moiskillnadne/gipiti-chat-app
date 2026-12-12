import { describe, expect, it, vi } from "vitest";

import { trackOnce } from "../track-once";

const createMemoryStorage = () => {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
  };
};

describe("trackOnce", () => {
  it("fires the first time and not again for the same key", () => {
    const storage = createMemoryStorage();
    const fire = vi.fn();

    trackOnce("intent-1", fire, { storage });
    trackOnce("intent-1", fire, { storage });

    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("fires once per distinct key", () => {
    const storage = createMemoryStorage();
    const fire = vi.fn();

    trackOnce("intent-1", fire, { storage });
    trackOnce("intent-2", fire, { storage });

    expect(fire).toHaveBeenCalledTimes(2);
  });

  it("fires anyway when the storage throws", () => {
    const brokenStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    const fire = vi.fn();

    expect(() =>
      trackOnce("intent-1", fire, { storage: brokenStorage })
    ).not.toThrow();
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("fires when there is no storage", () => {
    const fire = vi.fn();

    trackOnce("intent-1", fire, { storage: null });

    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("keeps tab and browser markers apart", () => {
    const entries = new Map<string, string>();
    const sessionEntries = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => entries.set(key, value),
      },
      sessionStorage: {
        getItem: (key: string) => sessionEntries.get(key) ?? null,
        setItem: (key: string, value: string) => sessionEntries.set(key, value),
      },
    });
    const fire = vi.fn();

    trackOnce("intent-1", fire, { scope: "browser" });
    trackOnce("intent-1", fire, { scope: "browser" });
    trackOnce("intent-1", fire);

    expect(fire).toHaveBeenCalledTimes(2);
    expect(entries.size).toBe(1);
    expect(sessionEntries.size).toBe(1);
    vi.unstubAllGlobals();
  });
});
