import type {
  ApiModel,
  ApiModelList,
} from "@/server/api/v1/_schemas/api-model";
import type { ModelPriceList } from "@/server/modules/public-api/list-model-prices";

/** Resolves a key of the `modelList` translation namespace to its text. */
type ModelTextResolver = (key: string) => string;

const toMoneyOrNull = (
  amountMinor: number | null,
  currencyCode: string | null
): ApiModel["inputPricePerMillion"] =>
  amountMinor === null || currencyCode === null
    ? null
    : { amountMinor, currencyCode };

export const toApiModelListDto = (
  priceList: ModelPriceList,
  resolveText: ModelTextResolver
): ApiModelList => ({
  markup: priceList.markup,
  items: priceList.rows.map(
    ({ model, inputPerMillionMinor, outputPerMillionMinor }) => ({
      id: model.id,
      name: resolveText(model.nameKey),
      provider: model.provider,
      inputPricePerMillion: toMoneyOrNull(
        inputPerMillionMinor,
        priceList.currencyCode
      ),
      outputPricePerMillion: toMoneyOrNull(
        outputPerMillionMinor,
        priceList.currencyCode
      ),
    })
  ),
});
