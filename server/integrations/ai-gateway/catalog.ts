import { z } from "zod/v4";

import {
  type GatewayCatalog,
  type GatewayCatalogEntry,
  parseGatewayCatalog,
} from "@/server/integrations/ai-gateway/parse-catalog";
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

const CATALOG_REDIS_KEY = "ai-gateway:catalog:v6";
const CATALOG_FETCH_TIMEOUT_MS = 8000;
const CATALOG_RETRY_BACKOFF_MS = 30 * 1000;

const tierOutputSchema = z.object({
  minTokens: z.number(),
  usdPerToken: z.number(),
});

const nullableNumber = z.number().nullable();

const reasoningOptionSchema = z.object({
  type: z.string(),
  values: z.array(z.string()).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

/** The shape kept in Redis: the parsed entries and when they were fetched. */
const storedCatalogSchema = z.object({
  fetchedAtMs: z.number(),
  entries: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        ownedBy: z.string().nullable(),
        contextWindowTokens: nullableNumber,
        maxOutputTokens: nullableNumber,
        supportedParameters: z.array(z.string()),
        reasoningOptions: z.array(reasoningOptionSchema),
        pricing: z.object({
          inputUsdPerToken: nullableNumber,
          outputUsdPerToken: nullableNumber,
          inputCacheReadUsdPerToken: nullableNumber,
          inputCacheWriteUsdPerToken: nullableNumber,
          inputCacheWriteTiers: z.array(tierOutputSchema),
          inputTiers: z.array(tierOutputSchema),
          outputTiers: z.array(tierOutputSchema),
          variesByProvider: z.boolean(),
          webSearchUsdPerCall: nullableNumber,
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
