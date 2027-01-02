import { z } from "zod/v4";

const LANGUAGE_MODEL_TYPE = "language";

/** One token-count tier: the price that applies from `minTokens` upwards. */
export type GatewayPriceTier = {
  minTokens: number;
  usdPerToken: number;
};

/**
 * What the app uses of a language model's price. Every number is USD per
 * token (the catalog calls them strings; `0.00000025` is $0.25 per million).
 * `null` means the catalog states no usable price; a model whose input or
 * output price is null is never served.
 */
export type GatewayModelPricing = {
  inputUsdPerToken: number | null;
  outputUsdPerToken: number | null;
  inputCacheReadUsdPerToken: number | null;
  /** The cache-write price (above the input price); null when absent. */
  inputCacheWriteUsdPerToken: number | null;
  /** The write price by token count (tiered like the input price). */
  inputCacheWriteTiers: GatewayPriceTier[];
  inputTiers: GatewayPriceTier[];
  outputTiers: GatewayPriceTier[];
  /** True when the price depends on the provider that serves the request. */
  variesByProvider: boolean;
  /** USD per hosted web search call; null when absent or not above zero. */
  webSearchUsdPerCall: number | null;
};

/**
 * One way a model can be asked to reason, as the catalog states it:
 * `effort` with `values`, `toggle`, or `budget_tokens` with optional bounds.
 */
export type GatewayReasoningOption = {
  type: string;
  values?: string[];
  min?: number;
  max?: number;
};

export type GatewayCatalogEntry = {
  /** The gateway's id, `provider/model`. */
  id: string;
  name: string | null;
  ownedBy: string | null;
  /** The context window in tokens; null when the catalog states none. */
  contextWindowTokens: number | null;
  /** The output limit in tokens; null when the catalog states none. */
  maxOutputTokens: number | null;
  /** The catalog's `supported_parameters` strings; empty when it states none. */
  supportedParameters: string[];
  /** The catalog's `reasoning_options`, cleaned; empty when it states none. */
  reasoningOptions: GatewayReasoningOption[];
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
  cost: z.unknown().optional(),
  min: z.number().optional(),
});

/**
 * A tiers field that is present must parse completely: a dropped tier would
 * make the highest known price too low, and the worst-case hold of a request
 * too small. Null means "unreadable"; an absent field is an empty list.
 */
const parseTiers = (value: unknown): GatewayPriceTier[] | null => {
  if (value === undefined) {
    return [];
  }
  const parsedList = z.array(tierSchema).safeParse(value);
  if (!parsedList.success) {
    return null;
  }

  const tiers: GatewayPriceTier[] = [];
  for (const tier of parsedList.data) {
    const usdPerToken = parsePrice(tier.cost);
    if (usdPerToken === null) {
      return null;
    }
    tiers.push({ minTokens: tier.min ?? 0, usdPerToken });
  }

  return tiers;
};

// Strict about what the app uses (id, type), loose about the rest: the
// catalog holds dozens of pricing keys of other model kinds and adds more.
const rawPricingSchema = z.looseObject({
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  input_cache_read: z.unknown().optional(),
  input_cache_write: z.unknown().optional(),
  input_cache_write_tiers: z.unknown().optional(),
  input_tiers: z.unknown().optional(),
  output_tiers: z.unknown().optional(),
  varies_by_provider: z.unknown().optional(),
  web_search: z.unknown().optional(),
});

const rawEntrySchema = z.looseObject({
  id: z.string().min(1),
  type: z.string(),
  name: z.string().optional(),
  owned_by: z.string().optional(),
  context_window: z.unknown().optional(),
  max_tokens: z.unknown().optional(),
  supported_parameters: z.unknown().optional(),
  reasoning_options: z.unknown().optional(),
  pricing: rawPricingSchema.optional(),
});

const rawCatalogSchema = z.looseObject({ data: z.array(z.unknown()) });

const isPositive = (price: number | null): price is number =>
  price !== null && price > 0;

const positiveOrNull = (price: number | null): number | null =>
  isPositive(price) ? price : null;

/** The catalog states web search as USD per 1000 calls. */
const WEB_SEARCH_CALLS_PER_PRICE_UNIT = 1000;

const parseWebSearchUsdPerCall = (value: unknown): number | null => {
  const perThousand = parsePrice(value);

  return isPositive(perThousand)
    ? perThousand / WEB_SEARCH_CALLS_PER_PRICE_UNIT
    : null;
};

/** A token limit: a positive safe integer, else null (never an error). */
const parseTokenLimit = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;

const parseSupportedParameters = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const isNonNegativeSafeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** One option, keeping only the keys the app serves; null when it has no type. */
const parseReasoningOption = (
  value: unknown
): GatewayReasoningOption | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const { type, values, min, max } = value as Record<string, unknown>;
  if (typeof type !== "string" || type === "") {
    return null;
  }
  const hasStringValues =
    Array.isArray(values) && values.every((item) => typeof item === "string");

  return {
    type,
    ...(hasStringValues ? { values: values as string[] } : {}),
    ...(isNonNegativeSafeInteger(min) ? { min } : {}),
    ...(isNonNegativeSafeInteger(max) ? { max } : {}),
  };
};

const parseReasoningOptions = (value: unknown): GatewayReasoningOption[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const option = parseReasoningOption(item);

        return option === null ? [] : [option];
      })
    : [];

const toEntry = (raw: z.infer<typeof rawEntrySchema>): GatewayCatalogEntry => {
  const inputTiers = parseTiers(raw.pricing?.input_tiers);
  const outputTiers = parseTiers(raw.pricing?.output_tiers);
  const inputUsdPerToken = parsePrice(raw.pricing?.input);
  const outputUsdPerToken = parsePrice(raw.pricing?.output);

  // Warned once per catalog load (this runs when a body is parsed). Either
  // way the model ends up with no price and is never served.
  const hasUnreadableTiers = inputTiers === null || outputTiers === null;
  if (hasUnreadableTiers) {
    console.warn("[ai-gateway] catalog entry with unreadable price tiers", {
      modelId: raw.id,
    });
  } else if (
    (inputUsdPerToken !== null && !isPositive(inputUsdPerToken)) ||
    (outputUsdPerToken !== null && !isPositive(outputUsdPerToken))
  ) {
    console.warn("[ai-gateway] catalog entry with a non-positive price", {
      modelId: raw.id,
    });
  }

  // Unreadable write tiers fall back to none; the model stays served, but the
  // hold may then miss a dearer write tier, so it is made visible.
  const inputCacheWriteTiers = parseTiers(raw.pricing?.input_cache_write_tiers);
  if (inputCacheWriteTiers === null) {
    console.warn(
      "[ai-gateway] catalog entry with unreadable cache-write tiers",
      {
        modelId: raw.id,
      }
    );
  }

  const isPriceUsable =
    !hasUnreadableTiers &&
    isPositive(inputUsdPerToken) &&
    isPositive(outputUsdPerToken);

  return {
    id: raw.id,
    name: raw.name ?? null,
    ownedBy: raw.owned_by ?? null,
    contextWindowTokens: parseTokenLimit(raw.context_window),
    maxOutputTokens: parseTokenLimit(raw.max_tokens),
    supportedParameters: parseSupportedParameters(raw.supported_parameters),
    reasoningOptions: parseReasoningOptions(raw.reasoning_options),
    pricing: {
      inputUsdPerToken: isPriceUsable ? inputUsdPerToken : null,
      outputUsdPerToken: isPriceUsable ? outputUsdPerToken : null,
      // A zero cached-read price alone is allowed.
      inputCacheReadUsdPerToken: parsePrice(raw.pricing?.input_cache_read),
      // Only a positive write price counts; a zero is as good as none.
      inputCacheWriteUsdPerToken: positiveOrNull(
        parsePrice(raw.pricing?.input_cache_write)
      ),
      inputCacheWriteTiers: inputCacheWriteTiers ?? [],
      inputTiers: inputTiers ?? [],
      outputTiers: outputTiers ?? [],
      variesByProvider: raw.pricing?.varies_by_provider === true,
      webSearchUsdPerCall: parseWebSearchUsdPerCall(raw.pricing?.web_search),
    },
  };
};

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
