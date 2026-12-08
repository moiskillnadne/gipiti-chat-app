---
date: 2026-12-08
status: done
branch: feat/public-api-web-search
session: 1646cd48-07cb-4dce-ac05-916043b6407d
---

# Public API: web_search on /v1/responses for OpenAI models

## Context

Dictator TG (built on Hermes Agent) sends `/v1/responses` with a hosted `{"type":"web_search"}` tool, and the public API refuses every hosted tool with 400, so the client breaks where an Anthropic or OpenAI key "just works". The tools were refused because a search costs money on top of the tokens (a fee per call plus the pages fed back as input), and the budget is held before the request. The owner wants web search supported; the other hosted tools stay refused (allow-list by type, unknown types refused).

Probes through the AI Gateway on 2026-12-08 (raw answers in the session scratchpad, about $0.6 spent):

| Model, request | Searches | Cap honoured | Input tokens | Cost reported |
|---|---|---|---|---|
| `openai/gpt-6-luna`, `tools:[{type:"web_search"}]` | 1 | yes (`max_tool_calls: 1` → 1) | 4 779 (8 700 in a streamed run) | $0.0106, of it $0.010 the search; `billableWebSearchCalls: 1` |
| same, `stream: true` | 1 | yes | 8 700 | cost in `response.completed` `provider_metadata.gateway`, `x-generation-id` header present |
| `google/gemini-3.5-flash` | 6 (4 with `max_tool_calls: 1`) | **no** | 24 | $0.097 with 6 billable; the capped run reported none billable though 4 queries ran |
| `spacexai/grok-4.7`, `max_tool_calls: 2` | 10 | **no** | 202 482 | **$0.43** for one question |
| `anthropic/claude-sonnet-5.5`, `{type:"web_search"}` | 0 | — | 47 | ignored silently, the model said it has no web access |
| same, native `{type:"web_search_20250305", max_uses:1}` | 1 | yes | 12 383 | `cost` 0 (BYOK), `marketCost` $0.036 |
| `openai/gpt-6-luna` chat `web_search_options: {}` | 0 | — | 30 | ignored silently |

Conclusion: only OpenAI models on `/v1/responses` are safe now: the gateway honours the cap and reports the full cost, which the existing settlement already charges (`extract-cost.ts` takes the highest cost field; `response.completed` is read). Grok and Gemini ignore the cap (unbounded cost), Anthropic needs its own tool type (a later step), chat `web_search_options` does nothing.

## Rules

- Allowed only when all hold, else the existing hosted-tool 400 (with a specific text for "this model/route does not support web search"):
  - route `/v1/responses` (not the chat route, not the Cursor path: neither was probed);
  - the tool is exactly `type: "web_search"` (its own fields like `search_context_size`, `user_location`, `filters` pass through); at most one such tool;
  - the model's gateway id starts with `openai/`;
  - the catalog has a positive `pricing.web_search` for it (dollars per 1000 calls).
- `max_tool_calls` sent upstream = min(client's value if a positive integer, affordable searches, `WEB_SEARCH_MAX_CALLS` = 3). A client value that is not a positive integer is 400 `invalid_request`, `param: max_tool_calls`.
- Price of one search for the hold: `webSearchUsdPerCall × VARIES_BY_PROVIDER factor` + `WEB_SEARCH_CONTEXT_TOKENS` (24 000; probes saw 4.7k–8.7k) × `maxInputUsdPerToken`.
- `minimumUsd` includes 1 search, `wantedUsd` includes the cap. After the hold: the first search is always kept; each further one only while the output left is at least min(requested or default cap, `WEB_SEARCH_MIN_ANSWER_TOKENS` = 1024), so a low balance does not buy searches and leave a reasoning model no room to answer (review finding); the output cap is what is left after input and those searches. Still 402 if even 1 search + `MIN_OUTPUT_TOKENS` do not fit.
- Charge: unchanged (real cost from the answer / lookup, markup 1.5). A real cost above the hold still logs `cost above the hold`.
- Replay: `prepareUpstreamBody` drops every `web_search_call` item from a Responses `input` array. Probed 2026-12-08: replaying the first answer's `output` (the usual `input += response.output` pattern) with that item is 400 from the gateway ("No tool output found for function call ws_…"); without it the second turn is 200. The item carries nothing the model needs (the answer text is in the following `message`).
- Log: the request line gets `webSearchCalls` (the gateway's `billableWebSearchCalls`, null when absent).

## Files

- `server/integrations/ai-gateway/parse-catalog.ts`: parse `pricing.web_search` (string dollars per 1000) into `webSearchUsdPerCall`; bump the Redis key in `catalog.ts` to `ai-gateway:catalog:v3` so an old cached copy without the field is not read.
- `server/modules/public-api/model-pricing.ts`: `ModelPricing.webSearchUsdPerCall: number | null` (with the varies-by-provider factor applied for the estimate).
- `server/modules/public-api/validate-request-body.ts`: `findUnsupportedInput(body, shape, { isWebSearchAllowed })`: a `web_search` tool passes when allowed; a refused `web_search` says why (route/model). `findHostedTool` from PR #374 is the place.
- `server/modules/public-api/estimate-cost.ts`: read `max_tool_calls`, add `webSearch: { maxCalls, usdPerCall } | null` to `CostEstimate`, fold it into `wantedUsd`/`minimumUsd`; `affordableOutputTokens` subtracts the searches it keeps; new `affordableSearchCalls`.
- `server/modules/public-api/prepare-upstream-body.ts`: set `max_tool_calls` when the estimate has web search; drop `web_search_call` items from a Responses `input`.
- `server/modules/public-api/handle-generation.ts`: compute `isWebSearchAllowed` (route name, `model.gatewayId` prefix, pricing), pass the search count to `prepareUpstreamBody`.
- `server/modules/public-api/extract-cost.ts` + `request-log.ts` / `relay-settlement.ts`: read `billableWebSearchCalls` and log it.
- Docs: `messages/ru.json` (a line on the docs page: web search works for OpenAI models on `/v1/responses`, priced per call, at most 3 per request), `app/api-keys/docs/_lib/error-rows.ts` only if a new code appears (none planned), `docs/plans/api-keys/spike-findings.md` (the probe table above), `docs/plans/api-keys/requirements.md` (dated note), `CLAUDE.md` (Public API section: what is refused / how a request is priced).

## Order

1. Branch `feat/public-api-web-search` from `fix/public-api-docs-ui` (it needs `findHostedTool`); the PR targets `main` and is opened after #374 is merged, or rebased onto `main` then.
2. Catalog price parsing + `ModelPricing`, tests.
3. Validation rules, tests (allowed / wrong route / non-OpenAI / no price / two web_search tools / bad `max_tool_calls`).
4. Estimate, affordable searches, output cap, `max_tool_calls` in the upstream body, tests.
5. Handler wiring + `webSearchCalls` in the log, `handle-generation.test.ts` cases with a fake answer carrying `billableWebSearchCalls`.
6. Integration test in `public-generation.integration.test.ts`: a fake gateway answer with a search, charged once with the reported cost, holds released.
7. Docs and notes. `pnpm check`.
8. Live check (implementer is coder subagent for steps 2–6; review by the `review` agent before the PR).

## Risks

- A later turn that replays `web_search_call` items: confirmed refused by the gateway, handled by dropping the items (see Rules). Hermes itself does not replay them.
- Each search re-reading the whole prompt (review question): probed, not the case; the prompt is billed once per request, a search adds about 4k to 5.5k tokens (spike-findings).
- Search context larger than 24k tokens (`search_context_size: "high"`) makes the real cost exceed the hold; it is logged and `chargeUsage` floors at zero. Bounded by the cap of 3.
- The gateway could start ignoring the cap for OpenAI: the `cost above the hold` log would show it.
- `max_tool_calls` limits built-in tool calls only (OpenAI docs); function tools are unaffected.

## Verification

- Unit tests per step; `pnpm check`; `pnpm test:integration` for the public-generation suite.
- Local end-to-end on `pnpm dev` with a local tester key (flag override cookie): `curl` `/api/public/v1/responses` with `gpt-6-luna` + `web_search`, streamed and not → 200, a `web_search_call` item, one `Transaction` row whose amount = reported cost × FX × 1.5, the log line with `webSearchCalls: 1`; same with `grok-4.7` → 400 naming the reason; `max_tool_calls: 0` → 400.
- Two-turn replay through the local API with the `web_search_call` item left in `input` → 200.
- After deploy: the owner retries Dictator TG; check `[public-api] request` in Vercel for `webSearchCalls`.
