import type {
  GatewayCatalogEntry,
  GatewayPriceTier,
} from "@/server/integrations/ai-gateway/parse-catalog";

/**
 * For a model whose price varies by provider, the estimate is the highest
 * known price times this. The catalog's headline price is one provider's
 * price and the gateway may route to a dearer one. The charge itself always
 * uses the cost the gateway reports; this only sizes the hold before a request.
 */
export const VARIES_BY_PROVIDER_ESTIMATE_FACTOR = 2;

/** What a listed model costs the gateway, USD per token. */
export type ModelPricing = {
  /** The headline base price; what the price page shows. */
  inputUsdPerToken: number;
  outputUsdPerToken: number;
  /** Cached input read price, when the catalog has one. */
  cachedInputUsdPerToken: number | null;
  /**
   * The price the estimate before a request uses: the highest price over the
   * token-count tiers (the base price when there are none) and the cache-write
   * price (a written prompt costs more than a plain one), times
   * `VARIES_BY_PROVIDER_ESTIMATE_FACTOR` when the price varies by provider.
   * A long context or a dearer provider must not make the hold too small.
   */
  maxInputUsdPerToken: number;
  maxOutputUsdPerToken: number;
  /** The price depends on the serving provider; the price page may say so. */
  variesByProvider: boolean;
  /**
   * USD per hosted web search call for the estimate (times the varies-by-
   * provider factor), null when the catalog has no positive price.
   */
  webSearchUsdPerCall: number | null;
};

const highestPrice = (
  basePrice: number,
  tiers: readonly GatewayPriceTier[]
): number => Math.max(basePrice, ...tiers.map((tier) => tier.usdPerToken));

const isStrictlyPositive = (price: number | null): price is number =>
  price !== null && price > 0;

/**
 * The prices of a catalog entry, or null when its input or output price is
 * missing or not strictly positive: a model without a real catalog price is
 * never served (a price of 0 would list it as free). A zero cached-read
 * price alone is fine.
 */
export const getModelPricing = (
  entry: GatewayCatalogEntry
): ModelPricing | null => {
  const { inputUsdPerToken, outputUsdPerToken, inputCacheReadUsdPerToken } =
    entry.pricing;
  if (
    !(
      isStrictlyPositive(inputUsdPerToken) &&
      isStrictlyPositive(outputUsdPerToken)
    )
  ) {
    return null;
  }

  const estimateFactor = entry.pricing.variesByProvider
    ? VARIES_BY_PROVIDER_ESTIMATE_FACTOR
    : 1;

  return {
    inputUsdPerToken,
    outputUsdPerToken,
    cachedInputUsdPerToken: inputCacheReadUsdPerToken,
    maxInputUsdPerToken:
      Math.max(
        highestPrice(inputUsdPerToken, entry.pricing.inputTiers),
        highestPrice(
          entry.pricing.inputCacheWriteUsdPerToken ?? 0,
          entry.pricing.inputCacheWriteTiers
        )
      ) * estimateFactor,
    maxOutputUsdPerToken:
      highestPrice(outputUsdPerToken, entry.pricing.outputTiers) *
      estimateFactor,
    variesByProvider: entry.pricing.variesByProvider,
    webSearchUsdPerCall:
      entry.pricing.webSearchUsdPerCall === null
        ? null
        : entry.pricing.webSearchUsdPerCall * estimateFactor,
  };
};
