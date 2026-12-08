import { z } from "zod/v4";

import { getUpstashClient } from "@/server/integrations/redis/client";

/** The public catalog; it needs no credentials. */
export const GATEWAY_CATALOG_URL = "https://ai-gateway.vercel.sh/v1/models";

/** A copy younger than this is served without asking the gateway. */
export const CATALOG_FRESH_FOR_MS = 60 * 60 * 1000;

/**
 * How long a copy stays in Redis. Longer than it stays fresh on purpose: an
 * expired copy is still the "last good one" a cold instance serves when the
 * gateway cannot be reached.
 */
const CATALOG_REDIS_TTL_SECONDS = 24 * 60 * 60;

const CATALOG_REDIS_KEY = "ai-gateway:catalog:v1";
const CATALOG_FETCH_TIMEOUT_MS = 8000;
const CATALOG_RETRY_BACKOFF_MS = 30 * 1000;
const LANGUAGE_MODEL_TYPE = "language";

/** One token-count tier: the price that applies from `minTokens` upwards. */
export type GatewayPriceTier = {
  minTokens: number;
  usdPerToken: number;
};

/**
 * What the app uses of a language model's price. Every number is USD per
 * token (the catalog calls them strings; `0.00000025` is $0.25 per million).
 * `null` means the catalog states no usable price.
 */
export type GatewayModelPricing = {
  inputUsdPerToken: number | null;
  outputUsdPerToken: number | null;
  inputCacheReadUsdPerToken: number | null;
  inputTiers: GatewayPriceTier[];
  outputTiers: GatewayPriceTier[];
  /** True when the price depends on the provider that serves the request. */
  variesByProvider: boolean;
};

export type GatewayCatalogEntry = {
  /** The gateway's id, `provider/model`. */
  id: string;
  name: string | null;
  ownedBy: string | null;
  pricing: GatewayModelPricing;
};

/** The language models of the catalog by gateway id. */
export type GatewayCatalog = ReadonlyMap<string, GatewayCatalogEntry>;

/** A price as the catalog writes it: a decimal string, or something else. */
const parsePrice = (value: unknown): number | null => {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const tierSchema = z.object({
  cost: z.unknown(),
  min: z.number().optional(),
});

const parseTiers = (value: unknown): GatewayPriceTier[] => {
  const parsedList = z.array(tierSchema).safeParse(value);
  if (!parsedList.success) {
    return [];
  }

  return parsedList.data.flatMap((tier) => {
    const usdPerToken = parsePrice(tier.cost);

    return usdPerToken === null
      ? []
      : [{ minTokens: tier.min ?? 0, usdPerToken }];
  });
};

// Strict about what the app uses (id, type), loose about the rest: the
// catalog holds dozens of pricing keys of other model kinds and adds more.
const rawPricingSchema = z.looseObject({
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  input_cache_read: z.unknown().optional(),
  input_tiers: z.unknown().optional(),
  output_tiers: z.unknown().optional(),
  varies_by_provider: z.unknown().optional(),
});

const rawEntrySchema = z.looseObject({
  id: z.string().min(1),
  type: z.string(),
  name: z.string().optional(),
  owned_by: z.string().optional(),
  pricing: rawPricingSchema.optional(),
});

const rawCatalogSchema = z.looseObject({ data: z.array(z.unknown()) });

const toEntry = (raw: z.infer<typeof rawEntrySchema>): GatewayCatalogEntry => ({
  id: raw.id,
  name: raw.name ?? null,
  ownedBy: raw.owned_by ?? null,
  pricing: {
    inputUsdPerToken: parsePrice(raw.pricing?.input),
    outputUsdPerToken: parsePrice(raw.pricing?.output),
    inputCacheReadUsdPerToken: parsePrice(raw.pricing?.input_cache_read),
    inputTiers: parseTiers(raw.pricing?.input_tiers),
    outputTiers: parseTiers(raw.pricing?.output_tiers),
    variesByProvider: raw.pricing?.varies_by_provider === true,
  },
});

/**
 * Reads the catalog's response body into language-model entries. One entry
 * that does not fit the schema is skipped, not the whole catalog; a body that
 * is not a catalog at all, or has no language model, is an error, so a
 * broken response never replaces a good copy.
 */
export const parseGatewayCatalog = (body: unknown): GatewayCatalogEntry[] => {
  const envelope = rawCatalogSchema.parse(body);
  const entries = envelope.data.flatMap((candidate) => {
    const parsed = rawEntrySchema.safeParse(candidate);

    return parsed.success && parsed.data.type === LANGUAGE_MODEL_TYPE
      ? [toEntry(parsed.data)]
      : [];
  });
  if (entries.length === 0) {
    throw new Error("The gateway catalog has no language model");
  }

  return entries;
};

const tierOutputSchema = z.object({
  minTokens: z.number(),
  usdPerToken: z.number(),
});

const nullableNumber = z.number().nullable();

/** The shape kept in Redis: the parsed entries and when they were fetched. */
const storedCatalogSchema = z.object({
  fetchedAtMs: z.number(),
  entries: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        ownedBy: z.string().nullable(),
        pricing: z.object({
          inputUsdPerToken: nullableNumber,
          outputUsdPerToken: nullableNumber,
          inputCacheReadUsdPerToken: nullableNumber,
          inputTiers: z.array(tierOutputSchema),
          outputTiers: z.array(tierOutputSchema),
          variesByProvider: z.boolean(),
        }),
      })
    )
    .min(1),
});

type StoredCatalog = z.infer<typeof storedCatalogSchema>;

/** Where the shared copy lives; Redis in production, absent or a fake in tests. */
export type CatalogCache = {
  read: () => Promise<unknown>;
  write: (value: StoredCatalog) => Promise<void>;
};

export type GatewayCatalogDeps = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** `null` keeps only the in-process copy. */
  cache?: CatalogCache | null;
  freshForMs?: number;
};

const toCatalog = (entries: GatewayCatalogEntry[]): GatewayCatalog =>
  new Map(entries.map((entry) => [entry.id, entry]));

/** Only the error's name and message: never a response body. */
const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";

const createRedisCache = (): CatalogCache | null => {
  const redis = getUpstashClient();
  if (!redis) {
    return null;
  }

  return {
    read: () => redis.get(CATALOG_REDIS_KEY),
    write: async (value) => {
      await redis.set(CATALOG_REDIS_KEY, value, {
        ex: CATALOG_REDIS_TTL_SECONDS,
      });
    },
  };
};

type LoadedCopy = { catalog: GatewayCatalog; fetchedAtMs: number };

/**
 * The catalog loader: one in-process copy, one shared copy in Redis, one
 * fetch at a time. When a refresh fails the last good copy keeps being
 * served (however old); `null` only when there has never been one.
 */
export const createGatewayCatalogLoader = ({
  fetchImpl = fetch,
  now = Date.now,
  cache = createRedisCache(),
  freshForMs = CATALOG_FRESH_FOR_MS,
}: GatewayCatalogDeps = {}): {
  getGatewayCatalog: () => Promise<GatewayCatalog | null>;
} => {
  const state: { lastGood: LoadedCopy | null } = { lastGood: null };
  let refreshInFlight: Promise<GatewayCatalog | null> | null = null;
  let retryNotBeforeMs = 0;

  const isFresh = (copy: LoadedCopy | null): copy is LoadedCopy =>
    copy !== null && now() - copy.fetchedAtMs < freshForMs;

  const remember = (stored: StoredCatalog): LoadedCopy => {
    const copy = {
      catalog: toCatalog(stored.entries),
      fetchedAtMs: stored.fetchedAtMs,
    };
    if (!state.lastGood || copy.fetchedAtMs >= state.lastGood.fetchedAtMs) {
      state.lastGood = copy;
    }

    return copy;
  };

  const readSharedCopy = async (): Promise<LoadedCopy | null> => {
    if (!cache) {
      return null;
    }
    try {
      const parsed = storedCatalogSchema.safeParse(await cache.read());

      return parsed.success ? remember(parsed.data) : null;
    } catch (error) {
      console.error(
        "[ai-gateway] catalog cache read failed",
        describeError(error)
      );

      return null;
    }
  };

  const fetchCatalog = async (): Promise<StoredCatalog> => {
    const response = await fetchImpl(GATEWAY_CATALOG_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(CATALOG_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`The gateway catalog answered ${response.status}`);
    }

    return {
      fetchedAtMs: now(),
      entries: parseGatewayCatalog(await response.json()),
    };
  };

  const writeSharedCopy = async (stored: StoredCatalog): Promise<void> => {
    if (!cache) {
      return;
    }
    try {
      await cache.write(stored);
    } catch (error) {
      console.error(
        "[ai-gateway] catalog cache write failed",
        describeError(error)
      );
    }
  };

  const refresh = async (): Promise<GatewayCatalog | null> => {
    const shared = await readSharedCopy();
    if (isFresh(shared)) {
      return shared.catalog;
    }

    try {
      const stored = await fetchCatalog();
      const copy = remember(stored);
      await writeSharedCopy(stored);

      return copy.catalog;
    } catch (error) {
      console.error(
        "[ai-gateway] catalog refresh failed",
        describeError(error)
      );
      retryNotBeforeMs = now() + CATALOG_RETRY_BACKOFF_MS;

      return state.lastGood?.catalog ?? null;
    }
  };

  const getGatewayCatalog = (): Promise<GatewayCatalog | null> => {
    const current = state.lastGood;
    if (isFresh(current)) {
      return Promise.resolve(current.catalog);
    }
    // After a failure the gateway is left alone for a moment, so an outage
    // does not make every request wait for the fetch timeout.
    if (now() < retryNotBeforeMs) {
      return Promise.resolve(state.lastGood?.catalog ?? null);
    }
    refreshInFlight ??= refresh().finally(() => {
      refreshInFlight = null;
    });

    return refreshInFlight;
  };

  return { getGatewayCatalog };
};

const defaultLoader = createGatewayCatalogLoader();

/** The gateway's language models and their prices, cached for an hour. */
export const getGatewayCatalog = (): Promise<GatewayCatalog | null> =>
  defaultLoader.getGatewayCatalog();
