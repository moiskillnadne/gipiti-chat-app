import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CATALOG_FRESH_FOR_MS,
  type CatalogCache,
  createGatewayCatalogLoader,
  GATEWAY_CATALOG_URL,
} from "@/server/integrations/ai-gateway/catalog";

import { PLAIN_ENTRY, rawCatalogBody } from "./catalog-fixtures";

vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => null,
}));

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("the catalog loader", () => {
  let nowMs: number;
  const now = (): number => nowMs;

  beforeEach(() => {
    nowMs = 1_000_000;
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches the public catalog over HTTPS with a timeout and no credentials", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(rawCatalogBody([PLAIN_ENTRY])));
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });

    // Act
    const catalog = await getGatewayCatalog();

    // Assert
    expect(catalog?.get(PLAIN_ENTRY.id)?.pricing.outputUsdPerToken).toBe(
      0.000_01
    );
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(GATEWAY_CATALOG_URL);
    expect(String(url).startsWith("https://")).toBe(true);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
  });

  it("serves the copy it holds without fetching again while it is fresh", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(rawCatalogBody([PLAIN_ENTRY])));
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });
    await getGatewayCatalog();

    // Act
    nowMs += CATALOG_FRESH_FOR_MS - 1;
    await getGatewayCatalog();

    // Assert
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("fetches again once the copy is an hour old", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        jsonResponse(rawCatalogBody([PLAIN_ENTRY]))
      );
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });
    await getGatewayCatalog();

    // Act
    nowMs += CATALOG_FRESH_FOR_MS;
    await getGatewayCatalog();

    // Assert
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("shares one in-flight fetch between concurrent callers", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        jsonResponse(rawCatalogBody([PLAIN_ENTRY]))
      );
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });

    // Act
    const [first, second, third] = await Promise.all([
      getGatewayCatalog(),
      getGatewayCatalog(),
      getGatewayCatalog(),
    ]);

    // Assert
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
    expect(second).toBe(third);
  });

  it("keeps serving the last good copy when a refresh fails, and logs without the body", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(rawCatalogBody([PLAIN_ENTRY])))
      .mockResolvedValueOnce(new Response("SECRET BODY", { status: 500 }));
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });
    await getGatewayCatalog();
    nowMs += CATALOG_FRESH_FOR_MS;

    // Act
    const catalog = await getGatewayCatalog();

    // Assert
    expect(catalog?.has(PLAIN_ENTRY.id)).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      "[ai-gateway] catalog refresh failed",
      expect.not.stringContaining("SECRET BODY")
    );
  });

  it("returns null when there never was a good copy", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("network down"));
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });

    // Act
    const catalog = await getGatewayCatalog();

    // Assert
    expect(catalog).toBeNull();
  });

  it("leaves the gateway alone for a moment after a failure", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("network down"));
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });
    await getGatewayCatalog();

    // Act
    nowMs += 1000;
    await getGatewayCatalog();

    // Assert
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not replace a good copy with a body that is not a catalog", async () => {
    // Arrange
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(rawCatalogBody([PLAIN_ENTRY])))
      .mockResolvedValueOnce(jsonResponse({ data: [] }));
    const { getGatewayCatalog } = createGatewayCatalogLoader({
      fetchImpl,
      now,
      cache: null,
    });
    await getGatewayCatalog();
    nowMs += CATALOG_FRESH_FOR_MS;

    // Act
    const catalog = await getGatewayCatalog();

    // Assert
    expect(catalog?.has(PLAIN_ENTRY.id)).toBe(true);
  });

  describe("with a shared cache", () => {
    const makeCache = (): CatalogCache & {
      stored: unknown;
      write: ReturnType<typeof vi.fn>;
    } => {
      const cache = {
        stored: null as unknown,
        read: vi.fn(() => Promise.resolve(cache.stored)),
        write: vi.fn((value: unknown) => {
          cache.stored = value;

          return Promise.resolve();
        }),
      };

      return cache as never;
    };

    it("writes a fetched copy and lets a cold instance use it without fetching", async () => {
      // Arrange
      const cache = makeCache();
      const firstFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(rawCatalogBody([PLAIN_ENTRY])));
      await createGatewayCatalogLoader({
        fetchImpl: firstFetch,
        now,
        cache,
      }).getGatewayCatalog();
      const secondFetch = vi.fn<typeof fetch>();

      // Act
      const catalog = await createGatewayCatalogLoader({
        fetchImpl: secondFetch,
        now,
        cache,
      }).getGatewayCatalog();

      // Assert
      expect(catalog?.has(PLAIN_ENTRY.id)).toBe(true);
      expect(catalog?.get(PLAIN_ENTRY.id)?.contextWindowTokens).toBe(1_000_000);
      expect(catalog?.get(PLAIN_ENTRY.id)?.maxOutputTokens).toBe(64_000);
      expect(catalog?.get(PLAIN_ENTRY.id)?.supportedParameters).toEqual(
        PLAIN_ENTRY.supported_parameters
      );
      expect(catalog?.get(PLAIN_ENTRY.id)?.reasoningOptions).toEqual(
        PLAIN_ENTRY.reasoning_options
      );
      expect(secondFetch).not.toHaveBeenCalled();
    });

    it("serves a stale shared copy when the gateway cannot be reached", async () => {
      // Arrange
      const cache = makeCache();
      await createGatewayCatalogLoader({
        fetchImpl: vi
          .fn<typeof fetch>()
          .mockResolvedValue(jsonResponse(rawCatalogBody([PLAIN_ENTRY]))),
        now,
        cache,
      }).getGatewayCatalog();
      nowMs += 2 * CATALOG_FRESH_FOR_MS;

      // Act
      const catalog = await createGatewayCatalogLoader({
        fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new Error("down")),
        now,
        cache,
      }).getGatewayCatalog();

      // Assert
      expect(catalog?.has(PLAIN_ENTRY.id)).toBe(true);
    });

    it("works when the cache itself fails", async () => {
      // Arrange
      const cache: CatalogCache = {
        read: vi.fn().mockRejectedValue(new Error("redis down")),
        write: vi.fn().mockRejectedValue(new Error("redis down")),
      };
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(rawCatalogBody([PLAIN_ENTRY])));

      // Act
      const catalog = await createGatewayCatalogLoader({
        fetchImpl,
        now,
        cache,
      }).getGatewayCatalog();

      // Assert
      expect(catalog?.has(PLAIN_ENTRY.id)).toBe(true);
    });

    it("ignores a shared copy that does not match the schema", async () => {
      // Arrange
      const cache: CatalogCache = {
        read: vi.fn().mockResolvedValue({ fetchedAtMs: now(), entries: "x" }),
        write: vi.fn().mockResolvedValue(undefined),
      };
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(rawCatalogBody([PLAIN_ENTRY])));

      // Act
      await createGatewayCatalogLoader({
        fetchImpl,
        now,
        cache,
      }).getGatewayCatalog();

      // Assert
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    });
  });
});
