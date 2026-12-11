---
status: done
branch: feat/public-api-models-reasoning
---

# Public API: the models list tells which models reason

## Goal

With an Anthropic key Dictator offers a reasoning level picker; with a GIPITI key it offers only
the model. The API already passes `reasoning.effort` / `reasoning_effort` to the gateway and prices
it; what is missing is metadata. Our `GET /v1/models` says nothing about reasoning, so a client that
treats us as an unknown OpenAI-compatible server hides the picker.

The gateway catalog states it per model: `supported_parameters` (OpenRouter's field; `reasoning`
and `include_reasoning` among them) and `reasoning_options`, a list of
`{type: "effort", values: [...]}`, `{type: "toggle"}` or `{type: "budget_tokens", min?, max?}`
(survey of the catalog on 2026-12-11: 248 effort, 150 toggle, 31 budget_tokens; every
`supported_parameters` is a list of strings, values `max_tokens`, `stop`, `tools`, `tool_choice`,
`response_format`, `structured_outputs`, `temperature`, `reasoning`, `include_reasoning`). Pass both
through, as was done for the context window
(`2026-12-11-public-api-models-list-carries-the-context-window.md`).

## What changes

1. `server/integrations/ai-gateway/parse-catalog.ts`: `GatewayCatalogEntry` gets
   `supportedParameters: string[]` (the strings of the list; empty when absent or not a list) and
   `reasoningOptions: GatewayReasoningOption[]`, where an option is
   `{ type: string; values?: string[]; min?: number; max?: number }`: `type` a non-empty string,
   `values` kept only as a list of strings, `min` / `max` only as non-negative safe integers, any
   other key dropped, an option without a usable `type` skipped. Both raw fields are
   `z.unknown().optional()`, so a bad value never drops the model.
2. `server/integrations/ai-gateway/catalog.ts`: the stored shape carries both; the Redis key moves
   from `ai-gateway:catalog:v4` to `v5`.
3. `server/modules/public-api/resolve-model.ts`: `PublicModel` carries both.
4. `server/modules/public-api/handle-models.ts`: each model gets `supported_parameters` and
   `reasoning_options` (gateway shape, keys as the catalog writes them) when the list is not empty;
   an empty one is left out.
5. Tests: parser (good and bad shapes), the stored-copy round trip, the list.
6. Docs: `CLAUDE.md` (the catalog bullet, the Redis key, "Answers"), this plan.

Added after review:

7. `reasoning-estimate.ts`: `include_reasoning: true` (OpenRouter's spelling of `reasoning: {}`, now
   advertised in `supported_parameters`) counts as asking for reasoning by effort, so an Anthropic
   model's hold gets `EFFORT_ONLY_REASONING_TOKENS` like any effort-only request. Before, it passed
   through unpriced.
8. `handle-models.ts`: `supported_parameters` never names a parameter the API refuses
   (`web_search_options`, `background`) or strips (`STRIPPED_FIELDS` of `prepare-upstream-body.ts`);
   none of them is in today's catalog.

The change only adds fields.

## Risks

- We do not know what Dictator reads to decide on the picker. If it does not appear, ask its author.
- `supported_parameters` is the gateway's statement, filtered by step 8.
- `reasoning_options` advertises the highest efforts (`xhigh`, `max`); the 32 000-token effort-only
  guess was not measured against them. A real cost above the hold logs `cost above the hold`.
- The same empty-key-after-deploy window as v4 (no last good copy in the first hour if the gateway
  is down); accepted again.

## Verification

- `pnpm check`.
- After deploy: `GET https://api.gipiti.ru/v1/models` with a key shows the fields; the owner
  refreshes the provider's models in Dictator and looks for the reasoning picker.
