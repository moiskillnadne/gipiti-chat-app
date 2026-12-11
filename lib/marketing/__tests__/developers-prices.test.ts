import { describe, expect, it } from "vitest";

import type { ApiModelDto } from "@/client/shared/api/types";
import { GATEWAY_MODEL_IDS } from "@/lib/ai/gateway-model-ids";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { FALLBACK_MODEL_ID } from "@/lib/api-docs/code-snippets";

import { FEATURED_PRICE_MODEL_IDS } from "../developers-content";
import { pickFeaturedModels, pickSampleModelId } from "../developers-prices";

const buildModel = (id: string): ApiModelDto => ({
  id,
  name: id,
  provider: "openai",
  inputPricePerMillion: null,
  outputPricePerMillion: null,
});

describe("pickFeaturedModels", () => {
  it("returns the listed models in the order of the ids", () => {
    const models = [buildModel("b"), buildModel("a"), buildModel("c")];

    const picked = pickFeaturedModels(models, ["a", "b"]);

    expect(picked.map((model) => model.id)).toEqual(["a", "b"]);
  });

  it("skips an id that is not in the list", () => {
    const picked = pickFeaturedModels([buildModel("a")], ["x", "a"]);

    expect(picked.map((model) => model.id)).toEqual(["a"]);
  });

  it("returns nothing for an empty list", () => {
    expect(pickFeaturedModels([], ["a"])).toEqual([]);
  });
});

describe("pickSampleModelId", () => {
  it("prefers the first featured model present", () => {
    const models = [buildModel("z"), buildModel("b"), buildModel("a")];

    expect(pickSampleModelId(models, ["a", "b"])).toBe("a");
  });

  it("falls back to the first model of the list", () => {
    expect(pickSampleModelId([buildModel("z")], ["a"])).toBe("z");
  });

  it("uses the first featured id without a price list", () => {
    expect(pickSampleModelId(null, ["a", "b"])).toBe("a");
  });

  it("uses the placeholder only when there is nothing to pick", () => {
    expect(pickSampleModelId(null, [])).toBe(FALLBACK_MODEL_ID);
    expect(pickSampleModelId([], [])).toBe(FALLBACK_MODEL_ID);
  });
});

const servedTextModelIds = new Set(
  pickableChatModels
    .filter(
      (model) =>
        !(
          model.capabilities?.imageGeneration ||
          model.capabilities?.videoGeneration
        )
    )
    .map((model) => model.id)
);

describe("FEATURED_PRICE_MODEL_IDS", () => {
  it("names only text models the public API serves", () => {
    const unservedIds = FEATURED_PRICE_MODEL_IDS.filter(
      (modelId) => !servedTextModelIds.has(modelId)
    );

    expect(unservedIds).toEqual([]);
  });

  it("names only models that still exist", () => {
    const unknownIds = FEATURED_PRICE_MODEL_IDS.filter(
      (modelId) => !(modelId in GATEWAY_MODEL_IDS)
    );

    expect(unknownIds).toEqual([]);
  });
});
