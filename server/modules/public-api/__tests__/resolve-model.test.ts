import { describe, expect, it } from "vitest";

import { GATEWAY_MODEL_IDS } from "@/lib/ai/gateway-model-ids";
import { chatModels } from "@/lib/ai/models";
import {
  catalogOf,
  IMAGE_ENTRY,
  PLAIN_ENTRY,
  TIERED_ENTRY,
  UNPRICED_ENTRY,
  VARIES_BY_PROVIDER_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";

import { listPublicModels, resolvePublicModel } from "../resolve-model";

/** A priced catalog entry for the gateway id of a registry model. */
const pricedEntryFor = (shortId: keyof typeof GATEWAY_MODEL_IDS) => ({
  ...PLAIN_ENTRY,
  id: GATEWAY_MODEL_IDS[shortId],
});

const catalog = catalogOf(
  PLAIN_ENTRY,
  TIERED_ENTRY,
  VARIES_BY_PROVIDER_ENTRY,
  UNPRICED_ENTRY,
  IMAGE_ENTRY,
  // An image-capable language model that has a price, and the title model
  // (which shares its gateway model with nothing visible): not offered. Sonar
  // Pro is a hidden alias of Sonar: this entry prices the visible Sonar.
  pricedEntryFor("nano-banana-2.1"),
  pricedEntryFor("sonar-pro"),
  pricedEntryFor("title-model")
);

describe("listPublicModels", () => {
  it("carries the catalog's limits, null when it states none", () => {
    // Act
    const models = listPublicModels(catalog);

    // Assert
    const sonnet = models.find((model) => model.id === "sonnet-5.5");
    const grok = models.find((model) => model.id === "grok-4.7");
    expect(sonnet?.contextWindowTokens).toBe(1_000_000);
    expect(sonnet?.maxOutputTokens).toBe(64_000);
    expect(grok?.contextWindowTokens).toBeNull();
    expect(grok?.maxOutputTokens).toBeNull();
  });

  it("carries the catalog's reasoning data, empty when it states none", () => {
    // Act
    const models = listPublicModels(catalog);

    // Assert
    const sonnet = models.find((model) => model.id === "sonnet-5.5");
    const grok = models.find((model) => model.id === "grok-4.7");
    expect(sonnet?.supportedParameters).toContain("reasoning");
    expect(sonnet?.reasoningOptions).toEqual([
      { type: "effort", values: ["low", "medium", "high", "xhigh", "max"] },
    ]);
    expect(grok?.supportedParameters).toEqual([]);
    expect(grok?.reasoningOptions).toEqual([]);
  });

  it("lists the priced text models the picker shows, by short id, in registry order", () => {
    expect(listPublicModels(catalog).map((model) => model.id)).toEqual(
      ["grok-4.7", "sonnet-5.5", "deepseek-v4-flash", "sonar"].sort(
        (left, right) =>
          chatModels.findIndex((model) => model.id === left) -
          chatModels.findIndex((model) => model.id === right)
      )
    );
  });

  it("carries the gateway id, the provider and the prices of a model", () => {
    // Act
    const sonnet = listPublicModels(catalog).find(
      (model) => model.id === "sonnet-5.5"
    );

    // Assert
    expect(sonnet).toMatchObject({
      gatewayId: "anthropic/claude-sonnet-5.5",
      provider: "anthropic",
      pricing: { inputUsdPerToken: 0.000_002, outputUsdPerToken: 0.000_01 },
    });
  });

  it("never offers a model without a catalog price", () => {
    expect(listPublicModels(catalog).map((model) => model.id)).not.toContain(
      "gemini-4-argon"
    );
  });

  it("never offers image models, hidden models or the title model", () => {
    const ids = listPublicModels(catalog).map((model) => model.id);

    expect(ids).not.toContain("nano-banana-2.1");
    expect(ids).not.toContain("sonar-pro");
    expect(ids).not.toContain("title-model");
    expect(ids).not.toContain("memory-model");
  });

  it("offers nothing when the catalog has none of the models", () => {
    expect(
      listPublicModels(
        catalogOf(
          IMAGE_ENTRY,
          PLAIN_ENTRY.id ? { ...PLAIN_ENTRY, id: "x/y" } : {}
        )
      )
    ).toEqual([]);
  });
});

describe("resolvePublicModel", () => {
  it("resolves a short id", () => {
    expect(resolvePublicModel("sonnet-5.5", catalog)?.gatewayId).toBe(
      "anthropic/claude-sonnet-5.5"
    );
  });

  it("resolves a gateway id to the same model", () => {
    expect(resolvePublicModel("anthropic/claude-sonnet-5.5", catalog)?.id).toBe(
      "sonnet-5.5"
    );
  });

  it.each([
    ["an unknown id", "gpt-99"],
    ["an unpriced model", "gemini-4-argon"],
    ["the gateway id of an unpriced model", "google/gemini-4-argon"],
    ["an image model", "nano-banana-2.1"],
    ["a hidden model", "sonar-pro"],
    ["the title model", "title-model"],
    ["the memory model", "memory-model"],
    ["an empty id", ""],
    ["a prototype property name", "__proto__"],
  ])("refuses %s", (_name, requestedId) => {
    expect(resolvePublicModel(requestedId, catalog)).toBeNull();
  });
});
