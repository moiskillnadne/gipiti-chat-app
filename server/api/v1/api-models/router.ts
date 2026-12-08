import { getTranslations } from "@/lib/i18n/translate";
import { requireAuth } from "@/server/api/_kit/middleware";
import { toApiModelListDto } from "@/server/api/v1/_mappers/api-model";
import { v1 } from "@/server/api/v1/implementer";
import { isApiKeysEnabled } from "@/server/flags";
import { getGatewayCatalog } from "@/server/integrations/ai-gateway/catalog";
import { getBalance } from "@/server/modules/billing/balance";
import { getCurrencyPricing } from "@/server/modules/billing/fx";
import { listModelPrices } from "@/server/modules/public-api/list-model-prices";

/** Where the registry's `name` keys are translated. */
const MODEL_TEXT_NAMESPACE = "modelList";

export const apiModelsRouter = {
  list: v1.apiModels.list
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const { userId } = context.principal;
      const isEnabled = await isApiKeysEnabled.run({
        identify: { user: { id: userId } },
      });
      if (!isEnabled) {
        throw errors.FORBIDDEN({ data: { reason: "api_keys_unavailable" } });
      }

      const [catalog, balance, resolveText] = await Promise.all([
        getGatewayCatalog(),
        getBalance(userId),
        getTranslations(MODEL_TEXT_NAMESPACE),
      ]);
      if (!catalog) {
        throw errors.SERVICE_UNAVAILABLE();
      }

      const pricing = balance
        ? await getCurrencyPricing(balance.currencyCode)
        : null;

      return toApiModelListDto(
        listModelPrices({
          catalog,
          currencyCode: balance?.currencyCode ?? null,
          pricing,
        }),
        resolveText
      );
    }),
};
