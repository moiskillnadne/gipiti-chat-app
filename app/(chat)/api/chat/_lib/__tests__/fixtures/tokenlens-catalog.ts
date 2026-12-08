import type { ModelCatalog } from "tokenlens/core";

/** Gateway-style id of the fake model the TokenLens tests price. */
export const TOKENLENS_TEST_MODEL_ID = "test-provider/test-model";

/**
 * USD per 1M tokens. All five rates differ, so a token that is priced at the
 * wrong rate (or dropped) changes the total.
 */
export const TOKENLENS_TEST_RATES = {
  input: 2,
  output: 8,
  reasoning: 12,
  cacheRead: 0.5,
  cacheWrite: 3,
} as const;

/** A models.dev shaped catalog holding only the fake model. */
export const TOKENLENS_TEST_CATALOG = {
  "test-provider": {
    id: "test-provider",
    name: "Test provider",
    models: {
      "test-model": {
        id: "test-model",
        name: "Test model",
        modalities: { input: ["text"], output: ["text"] },
        limit: { context: 200_000, output: 8000 },
        cost: {
          input: TOKENLENS_TEST_RATES.input,
          output: TOKENLENS_TEST_RATES.output,
          reasoning: TOKENLENS_TEST_RATES.reasoning,
          cache_read: TOKENLENS_TEST_RATES.cacheRead,
          cache_write: TOKENLENS_TEST_RATES.cacheWrite,
        },
      },
    },
  },
} as unknown as ModelCatalog;
