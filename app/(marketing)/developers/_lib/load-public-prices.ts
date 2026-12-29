import { PHASE_PRODUCTION_BUILD } from "next/constants";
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

/** A read that gave no prices while the built site was revalidating. */
class PricesUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("No prices while revalidating", { cause });
    this.name = "PricesUnavailableError";
  }
}

/**
 * Throws while the built site is revalidating: Next then keeps serving the last
 * good page and tries again on a later request, instead of caching a page
 * without prices for an hour. Returns `null` otherwise (a build, `next dev`).
 */
const giveUp = (cause?: unknown): null => {
  const isRevalidating =
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD;
  if (isRevalidating) {
    throw new PricesUnavailableError(cause);
  }

  return null;
};

/**
 * The price list in rubles for the public pages. `null` (the pages show their
 * "unavailable" text) when there is no database configured (a fresh worktree
 * build), or when a build could not read the list or found no prices (no FX
 * rate).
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
    if (priceList && priceList.currencyCode !== null) {
      return {
        models: toApiModelListDto(priceList, resolveText).items,
        minorUnits: RUB_MINOR_UNITS,
      };
    }
  } catch (error) {
    unstable_rethrow(error);
    console.error("[developers] Could not read the model prices", error);

    return giveUp(error);
  }

  return giveUp();
};
