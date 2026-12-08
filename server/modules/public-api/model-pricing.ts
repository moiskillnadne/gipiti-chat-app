import type {
  GatewayCatalogEntry,
  GatewayPriceTier,
} from "@/server/integrations/ai-gateway/catalog";

/** What a listed model costs the gateway, USD per token. */
export type ModelPricing = {
  /** The base price; what the price page shows. */
  inputUsdPerToken: number;
  outputUsdPerToken: number;
  /** Cached input read price, when the catalog has one. */
  cachedInputUsdPerToken: number | null;
  /**
   * The highest price over the token-count tiers (the base price when there
   * are none). A long context costs more, and the estimate before a request
   * must cover the worst case.
   */
  maxInputUsdPerToken: number;
  maxOutputUsdPerToken: number;
};

const highestPrice = (
  basePrice: number,
  tiers: readonly GatewayPriceTier[]
): number => Math.max(basePrice, ...tiers.map((tier) => tier.usdPerToken));

/**
 * The prices of a catalog entry, or null when it states no input or no output
 * price: a model without a catalog price is never served.
 */
export const getModelPricing = (
  entry: GatewayCatalogEntry
): ModelPricing | null => {
  const { inputUsdPerToken, outputUsdPerToken, inputCacheReadUsdPerToken } =
    entry.pricing;
  if (inputUsdPerToken === null || outputUsdPerToken === null) {
    return null;
  }

  return {
    inputUsdPerToken,
    outputUsdPerToken,
    cachedInputUsdPerToken: inputCacheReadUsdPerToken,
    maxInputUsdPerToken: highestPrice(
      inputUsdPerToken,
      entry.pricing.inputTiers
    ),
    maxOutputUsdPerToken: highestPrice(
      outputUsdPerToken,
      entry.pricing.outputTiers
    ),
  };
};
