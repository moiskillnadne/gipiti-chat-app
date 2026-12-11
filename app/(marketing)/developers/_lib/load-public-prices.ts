import { unstable_rethrow } from "next/navigation";
import type { ApiModelDto } from "@/client/shared/api/types";
import { RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { getTranslations } from "@/lib/i18n/translate";
import { toApiModelListDto } from "@/server/api/v1/_mappers/api-model";
import { listPublicModelPrices } from "@/server/modules/public-api/list-public-model-prices";

/** Where the registry's `name` keys are translated. */
const MODEL_TEXT_NAMESPACE = "modelList";

export type PublicPrices = {
  models: ApiModelDto[];
  /** Minor units of the currency the prices are in. */
  minorUnits: number;
};

/**
 * The price list in rubles for the public pages. `null` (the pages show their
 * "unavailable" text) when there is no database configured (a fresh worktree
 * build), the list could not be read, or no prices exist yet (no FX rate).
 */
export const loadPublicPrices = async (): Promise<PublicPrices | null> => {
  if (!process.env.POSTGRES_URL) {
    return null;
  }

  try {
    const [priceList, resolveText] = await Promise.all([
      listPublicModelPrices(),
      getTranslations(MODEL_TEXT_NAMESPACE),
    ]);
    if (!priceList || priceList.currencyCode === null) {
      return null;
    }

    return {
      models: toApiModelListDto(priceList, resolveText).items,
      minorUnits: RUB_MINOR_UNITS,
    };
  } catch (error) {
    unstable_rethrow(error);
    console.error("[developers] Could not read the model prices", error);

    return null;
  }
};
