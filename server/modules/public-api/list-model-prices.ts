import { API_USAGE_MARKUP } from "@/lib/billing/constants";
import type { GatewayCatalog } from "@/server/integrations/ai-gateway/parse-catalog";
import { usdPerTokenToMinorPerMillion } from "@/server/modules/public-api/price-per-million";
import {
  listPublicModels,
  type PublicModel,
} from "@/server/modules/public-api/resolve-model";

export type ModelPriceRow = {
  model: PublicModel;
  /** Minor units per 1 000 000 tokens; null when no price can be shown. */
  inputPerMillionMinor: number | null;
  outputPerMillionMinor: number | null;
};

export type ModelPriceList = {
  /** The currency the prices are in; null when they are not shown. */
  currencyCode: string | null;
  markup: number;
  rows: ModelPriceRow[];
};

/**
 * The public models with their prices per million tokens in the caller's
 * currency. The prices are the base ones (the highest tier is only for the
 * estimate before a request). A caller without a balance row, or a currency
 * without a cached FX rate, gets the models with no prices.
 */
export const listModelPrices = ({
  catalog,
  currencyCode,
  pricing,
}: {
  catalog: GatewayCatalog;
  currencyCode: string | null;
  pricing: { minorUnits: number; fxRate: number | null } | null;
}): ModelPriceList => {
  const hasPrices = currencyCode !== null && pricing?.fxRate != null;
  const toMinor = (usdPerToken: number): number | null =>
    hasPrices && pricing?.fxRate != null
      ? usdPerTokenToMinorPerMillion({
          usdPerToken,
          fxRate: pricing.fxRate,
          minorUnits: pricing.minorUnits,
        })
      : null;

  return {
    currencyCode: hasPrices ? currencyCode : null,
    markup: API_USAGE_MARKUP,
    rows: listPublicModels(catalog).map((model) => ({
      model,
      inputPerMillionMinor: toMinor(model.pricing.inputUsdPerToken),
      outputPerMillionMinor: toMinor(model.pricing.outputUsdPerToken),
    })),
  };
};
