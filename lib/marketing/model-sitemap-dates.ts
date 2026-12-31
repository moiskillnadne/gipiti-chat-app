import { getModelLandingByModelId } from "./model-landings";
import type { CatalogModel } from "./models-catalog";

/**
 * The latest `updatedAt` of the landings these catalog models link to: the
 * `lastModified` of a page that lists them. `undefined` when none has a landing.
 */
export const getLatestLandingDate = (
  models: readonly CatalogModel[]
): string | undefined =>
  models
    .map((model) => getModelLandingByModelId(model.modelId)?.updatedAt)
    .filter((date): date is string => date !== undefined)
    // `YYYY-MM-DD` sorts as text.
    .sort()
    .at(-1);
