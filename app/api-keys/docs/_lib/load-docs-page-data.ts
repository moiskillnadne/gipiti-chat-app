import { unstable_rethrow } from "next/navigation";
import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import type {
  ApiKeyListDto,
  ApiModelDto,
  BillingBalanceDto,
} from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { getMinorUnits } from "@/server/modules/billing/currencies";

export type DocsPageData = {
  keys: ApiKeyListDto;
  balance: BillingBalanceDto["balance"];
  /** The priced models; `null` when the price list could not be read. */
  models: ApiModelDto[] | null;
  /** Minor units of the currency the prices are in (2 when there is none). */
  priceMinorUnits: number;
};

const DEFAULT_MINOR_UNITS = 2;

/**
 * Reads the models and prices. A failure (the provider's price list is down)
 * is not the page's failure: the steps still help, so it comes back as `null`.
 */
const loadModels = async (): Promise<ApiModelDto[] | null> => {
  try {
    const list = await createServerCaller().apiModels.list();

    return list.items;
  } catch (error) {
    unstable_rethrow(error);
    console.error("[api-keys] Could not read the model prices", error);

    return null;
  }
};

const findPriceCurrency = (models: readonly ApiModelDto[]): string | null =>
  models.find((model) => model.inputPricePerMillion)?.inputPricePerMillion
    ?.currencyCode ?? null;

/**
 * Everything the docs page reads from `/api/v1`: the keys answer (for the
 * base URL and the key limit), the balance (for the top bar) and the prices. A loader like this may be
 * imported only by pages and layouts.
 */
export const loadDocsPageData = async (): Promise<DocsPageData> => {
  const api = createServerCaller();
  const [{ keys, balance }, models] = await Promise.all([
    withLoginRedirect(async () => {
      const [keysAnswer, balanceAnswer] = await Promise.all([
        api.me.apiKeys.list(),
        api.me.billing.balance.get(),
      ]);

      return { keys: keysAnswer, balance: balanceAnswer.balance };
    }),
    loadModels(),
  ]);
  const currencyCode = models ? findPriceCurrency(models) : null;

  return {
    keys,
    balance,
    models,
    priceMinorUnits: currencyCode
      ? await getMinorUnits(currencyCode)
      : DEFAULT_MINOR_UNITS,
  };
};
