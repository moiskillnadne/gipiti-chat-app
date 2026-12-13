import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createBoundedCache,
  type FitOutput,
  outputBytes,
  resetImageFitCache,
  shareWork,
} from "../image-fit-cache";

const fitted = (byteLength: number): FitOutput => ({
  kind: "fitted",
  bytes: new Uint8Array(byteLength),
  mediaType: "image/jpeg",
  width: 1,
  height: 1,
  sourceWidth: 2,
  sourceHeight: 2,
  sourceBytes: 3,
  sha: "abc",
});

describe("createImageFitCache", () => {
  it("evicts the oldest entries when the byte cap is exceeded", () => {
    const cache = createBoundedCache<FitOutput>(100, 250, outputBytes);

    cache.set("a", fitted(100));
    cache.set("b", fitted(100));
    cache.set("c", fitted(100));

    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBeDefined();
    expect(cache.get("c")).toBeDefined();
  });

  it("evicts the oldest entry when the entry cap is exceeded", () => {
    const cache = createBoundedCache<FitOutput>(2, 1000, outputBytes);

    cache.set("a", { kind: "note", reason: "unfittable" });
    cache.set("b", { kind: "note", reason: "unfittable" });
    cache.set("c", { kind: "note", reason: "unfittable" });

    expect(cache.size()).toBe(2);
    expect(cache.get("a")).toBeUndefined();
  });

  it("treats a hit as use, so the least recently used entry goes first", () => {
    const cache = createBoundedCache<FitOutput>(2, 1000, outputBytes);
    cache.set("a", { kind: "note", reason: "unfittable" });
    cache.set("b", { kind: "note", reason: "unfittable" });

    cache.get("a");
    cache.set("c", { kind: "note", reason: "unfittable" });

    expect(cache.get("a")).toBeDefined();
    expect(cache.get("b")).toBeUndefined();
  });
});

describe("shareWork", () => {
  beforeEach(() => {
    resetImageFitCache();
  });

  it("runs the work once for two callers with the same key", async () => {
    const start = vi.fn(async () => "done");

    const [first, second] = await Promise.all([
      shareWork("k", start),
      shareWork("k", start),
    ]);

    expect(start).toHaveBeenCalledTimes(1);
    expect([first, second]).toEqual(["done", "done"]);
  });

  it("starts new work once the earlier work has settled", async () => {
    const start = vi.fn(async () => "done");

    await shareWork("k", start);
    await shareWork("k", start);

    expect(start).toHaveBeenCalledTimes(2);
  });
});
