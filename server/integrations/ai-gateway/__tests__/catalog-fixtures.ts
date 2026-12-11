import {
  type GatewayCatalog,
  type GatewayCatalogEntry,
  parseGatewayCatalog,
} from "@/server/integrations/ai-gateway/parse-catalog";

/**
 * Entries shaped like the live catalog (`GET /v1/models`, December 2026):
 * prices are strings of USD per token.
 */
export const PLAIN_ENTRY = {
  id: "anthropic/claude-sonnet-5.5",
  object: "model",
  owned_by: "anthropic",
  name: "Claude Sonnet 5.5",
  type: "language",
  context_window: 1_000_000,
  max_tokens: 64_000,
  supported_parameters: [
    "max_tokens",
    "tools",
    "reasoning",
    "include_reasoning",
  ],
  reasoning_options: [
    { type: "effort", values: ["low", "medium", "high", "xhigh", "max"] },
  ],
  pricing: {
    input: "0.000002",
    output: "0.00001",
    input_cache_read: "0.0000001",
    input_cache_write: "0.0000025",
    web_search: "10",
    regional: {
      us: { input: "0.0000022", output: "0.000011" },
    },
  },
};

export const TIERED_ENTRY = {
  id: "spacexai/grok-4.7",
  object: "model",
  owned_by: "spacexai",
  name: "Grok 4.7",
  type: "language",
  pricing: {
    input: "0.000002",
    input_tiers: [
      { cost: "0.000002", min: 0, max: 200_001 },
      { cost: "0.000004", min: 200_001 },
    ],
    output: "0.000006",
    output_tiers: [
      { cost: "0.000006", min: 0, max: 200_001 },
      { cost: "0.000012", min: 200_001 },
    ],
    input_cache_read: "0.0000005",
    input_cache_read_tiers: [
      { cost: "0.0000005", min: 0, max: 200_001 },
      { cost: "0.000001", min: 200_001 },
    ],
    service_tiers: {
      priority: { input: "0.000004", output: "0.000012" },
    },
  },
};

export const VARIES_BY_PROVIDER_ENTRY = {
  id: "deepseek/deepseek-v4-flash",
  object: "model",
  owned_by: "deepseek",
  name: "DeepSeek V4 Flash",
  type: "language",
  pricing: {
    input: "0.00000013",
    output: "0.00000026",
    input_cache_read: "0.000000028",
    varies_by_provider: true,
  },
};

/** A language model the gateway lists without a price. */
export const UNPRICED_ENTRY = {
  id: "google/gemini-4-argon",
  object: "model",
  owned_by: "google",
  name: "Gemini 4 Argon",
  type: "language",
};

export const IMAGE_ENTRY = {
  id: "openai/gpt-image-2.6-sunburst",
  object: "model",
  owned_by: "openai",
  name: "GPT Image",
  type: "image",
  pricing: { image: { standard: "0.04" } },
};

export const rawCatalogBody = (entries: unknown[]): { data: unknown[] } => ({
  data: entries,
});

export const catalogOf = (...entries: object[]): GatewayCatalog =>
  new Map(
    parseGatewayCatalog(rawCatalogBody(entries)).map(
      (entry: GatewayCatalogEntry) => [entry.id, entry]
    )
  );
