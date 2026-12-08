import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CATALOG_FRESH_FOR_MS,
  type CatalogCache,
  createGatewayCatalogLoader,
  GATEWAY_CATALOG_URL,
  parseGatewayCatalog,
} from "@/server/integrations/ai-gateway/catalog";

import {
  IMAGE_ENTRY,
  PLAIN_ENTRY,
  rawCatalogBody,
  TIERED_ENTRY,
  UNPRICED_ENTRY,
  VARIES_BY_PROVIDER_ENTRY,
} from "./catalog-fixtures";

vi.mock("@/server/integrations/redis/client", () => ({
  getUpstashClient: () => null,
}));

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("parseGatewayCatalog", () => {
  it("turns the string prices into numbers per token", () => {
    // Act
    const [entry] = parseGatewayCatalog(rawCatalogBody([PLAIN_ENTRY]));

    // Assert
    expect(entry).toEqual({
      id: "anthropic/claude-sonnet-5.5",
      name: "Claude Sonnet 5.5",
      ownedBy: "anthropic",
      pricing: {
        inputUsdPerToken: 0.000_002,
        outputUsdPerToken: 0.000_01,
        inputCacheReadUsdPerToken: 0.000_000_1,
        inputTiers: [],
        outputTiers: [],
        variesByProvider: false,
      },
    });
  });

  it("reads the token-count tiers", () => {
    // Act
    const [entry] = parseGatewayCatalog(rawCatalogBody([TIERED_ENTRY]));

    // Assert
    expect(entry.pricing.inputTiers).toEqual([
      { minTokens: 0, usdPerToken: 0.000_002 },
      { minTokens: 200_001, usdPerToken: 0.000_004 },
    ]);
    expect(entry.pricing.outputTiers).toEqual([
      { minTokens: 0, usdPerToken: 0.000_006 },
      { minTokens: 200_001, usdPerToken: 0.000_012 },
    ]);
  });

  it("flags a price that varies by provider", () => {
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([VARIES_BY_PROVIDER_ENTRY])
    );

    expect(entry.pricing.variesByProvider).toBe(true);
  });

  it("keeps a language model without a price, with null prices", () => {
    const [entry] = parseGatewayCatalog(rawCatalogBody([UNPRICED_ENTRY]));

    expect(entry.pricing.inputUsdPerToken).toBeNull();
    expect(entry.pricing.outputUsdPerToken).toBeNull();
  });

  it("drops models of other types and entries that do not fit", () => {
    // Act
    const entries = parseGatewayCatalog(
      rawCatalogBody([IMAGE_ENTRY, { nonsense: true }, null, PLAIN_ENTRY])
    );

    // Assert
    expect(entries.map((entry) => entry.id)).toEqual([PLAIN_ENTRY.id]);
  });

  it("treats a price that is not a plain decimal string as absent", () => {
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([
        {
          ...PLAIN_ENTRY,
          pricing: { input: "free", output: -1, input_cache_read: "" },
        },
      ])
    );

    expect(entry.pricing).toMatchObject({
      inputUsdPerToken: null,
      outputUsdPerToken: null,
      inputCacheReadUsdPerToken: null,
    });
  });

  it("refuses a body that is not a catalog or has no language model", () => {
    expect(() => parseGatewayCatalog({ models: [] })).toThrow();
    expect(() => parseGatewayCatalog(rawCatalogBody([IMAGE_ENTRY]))).toThrow();
  });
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
