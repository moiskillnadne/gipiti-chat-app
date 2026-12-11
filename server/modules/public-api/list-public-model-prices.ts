import { RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { getGatewayCatalog } from "@/server/integrations/ai-gateway/catalog";
import { getLatestFxRate } from "@/server/modules/billing/fx";
import {
  listModelPrices,
  type ModelPriceList,
} from "@/server/modules/public-api/list-model-prices";

/**
 * The public models with prices in rubles, for pages that know no account (the
 * public docs). `null` when the gateway catalog cannot be read. Without a
 * cached FX rate the rows come back with no prices. Errors from the catalog
 * or the database are thrown for the caller to handle.
 */
export const listPublicModelPrices =
  async (): Promise<ModelPriceList | null> => {
    const [catalog, fxRate] = await Promise.all([
      getGatewayCatalog(),
      getLatestFxRate("RUB"),
    ]);
    if (!catalog) {
      return null;
    }

    return listModelPrices({
      catalog,
      currencyCode: "RUB",
      pricing: { minorUnits: RUB_MINOR_UNITS, fxRate },
    });
  };
