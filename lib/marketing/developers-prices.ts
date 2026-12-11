import type { ApiModelDto } from "@/client/shared/api/types";

import { FALLBACK_MODEL_ID } from "@/lib/api-docs/code-snippets";

/**
 * The listed models that exist in the price list, in the order of `modelIds`.
 * A missing id is skipped, so the table never has a gap.
 */
export const pickFeaturedModels = (
  models: readonly ApiModelDto[],
  modelIds: readonly string[]
): ApiModelDto[] =>
  modelIds.flatMap((modelId) => {
    const model = models.find((candidate) => candidate.id === modelId);

    return model ? [model] : [];
  });

/**
 * The model the code samples send: the first featured one in the price list,
 * else the first model of the list. With no price list it is the first
 * featured id (a real model), and the placeholder only when that list is empty.
 */
export const pickSampleModelId = (
  models: readonly ApiModelDto[] | null,
  modelIds: readonly string[]
): string => {
  if (!models) {
    return modelIds[0] ?? FALLBACK_MODEL_ID;
  }

  return (
    pickFeaturedModels(models, modelIds)[0]?.id ??
    models[0]?.id ??
    FALLBACK_MODEL_ID
  );
};
