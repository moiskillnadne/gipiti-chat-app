# AI Gateway over raw HTTP: spike findings (GIPITI-278)

Run on 2026-12-08 with a throwaway script (not in the repository): 14 paid requests on
`openai/gpt-5.4-nano`, `alibaba/qwen3.7-flash` and `deepseek/deepseek-v4-flash`, about
$0.002 in total. The first section is what the build takes from it; the rest is the
evidence as the spike recorded it.

## Decisions for the build

1. **Cost source: the answer itself.** Bill `gatewayCost` (what the gateway debits),
   falling back to `cost`: `choices[0].message.provider_metadata.gateway` for a plain
   chat completion, `choices[0].delta.provider_metadata.gateway` in the last chunk of a
   stream, top-level `provider_metadata.gateway` for Responses, and
   `response.provider_metadata.gateway` in `response.completed` for a Responses stream.
2. **A client that leaves is still charged.** The gateway does not stop the upstream
   when its client disconnects, and it debits the full run. Our handler therefore keeps
   reading the gateway's stream to its end inside `after()` and takes the cost from the
   last chunk as usual.
3. **Fallback: the generation lookup.** If the upstream read fails before the cost
   chunk, `GET /v1/generation?id=` is polled (first try after about 8 s, until about
   40 s; it answered between 7.7 and 15.7 s). The id is on every chunk and in the
   `x-generation-id` header of a stream. If the lookup also fails, the charge is the
   pre-flight estimate and the event is logged with the generation id.
4. **No `ai-reporting-user` header in the first version.** It adds $0.000075 to every
   request. Attribution stays in our own `Transaction` rows (user and key).
5. **`max_tokens` is a budget hint, not a cap.** `alibaba/qwen3.7-flash` spent 1 020 to
   2 782 completion tokens with `max_tokens: 64` (reasoning tokens). The pre-flight
   estimate can therefore be exceeded; the in-flight holds and the floor at zero in
   `chargeUsage` bound the loss to what is on the balance.
6. **Estimates and the price page use the catalog's `input` and `output` prices**
   (strings, USD per token). For the 18 models with token-count tiers the estimate
   takes the highest tier; the price page shows the base price and says that long
   contexts cost more. The charge never uses the table: it uses the gateway's number.
7. **Cursor path confirmed.** `/cursor/v1/chat/completions` accepts flat tools and
   Responses-shaped bodies that `/v1/chat/completions` refuses with 400, and answers
   with a normal chat completion carrying the same cost fields. Our Cursor route
   forwards to it.
8. **What the client does not get back.** `provider_metadata.gateway` (routing
   internals and our cost in USD) and the cost fields of `usage` (`cost`,
   `market_cost`, `gateway_cost`, `cost_details`, `is_byok`) are removed from the
   answer and from the last chunk; token counts stay. Everything else is passed
   through byte for byte. This departs from "unchanged" in the plan.
9. **Token counts.** `usage.completion_tokens` in the answer includes reasoning
   tokens; `tokens_completion` in the lookup does not. Nothing in billing depends on
   token counts except the fallback of last resort.

Not tested by the spike and checked later on live clients: streaming and a real tool
call on the Cursor path, the exact tool `type` Cursor sends, Dictator.

## Evidence


Models used: `openai/gpt-5.4-nano` (reasoning, `max_tokens` and `max_completion_tokens` both tested), `alibaba/qwen3.7-flash` (cheapest in the app's list, reasoning), `deepseek/deepseek-v4-flash` (reasoning). All three are gateway ids from `lib/ai/providers.ts`.

Paid requests: 14 in total (12 + 2). Two of them came back 400 and were probably not billed, but they are counted. Total spend is well under one cent (sum of the `cost` fields seen is about $0.002).

### Conclusion

Order of preference for billing a raw-HTTP request:

(a) A cost field inside the answer: USABLE, and it is the best source. Every successful response (chat completions non-streamed and streamed, responses non-streamed and streamed, and the `/cursor/v1` path) carries the cost in USD:
- chat non-streamed: `choices[0].message.provider_metadata.gateway.cost` (string) and `usage.cost` (number)
- chat streamed: in the LAST chunk (the one with `finish_reason`), `choices[0].delta.provider_metadata.gateway.cost` and `usage.cost`. Sent even WITHOUT `stream_options.include_usage`.
- responses non-streamed: `provider_metadata.gateway.cost` at the top level of the response object
- responses streamed: `response.provider_metadata.gateway.cost` inside the terminal `response.completed` event
- Caveat 1: `cost` is the inference price only. The amount debited from the gateway balance is `gatewayCost` = `cost + surchargeCost`. Sending `ai-reporting-user` added a surcharge of $0.000075 per request (`reportingTagWriteCost`), so the app must not forward that header (or must bill `gatewayCost`).
- Caveat 2: if the client aborts a stream, the cost chunk is never read (the cost chunk is the last one). See (b).

(b) The generation lookup (`GET /v1/generation?id=gen_...`): WORKS, returns `total_cost`, `gateway_cost`, `market_cost`, tokens, model, provider. Observed delay before it stops answering 404: 7.7 s to 15.7 s (10 lookups, median about 10 s). It is a fallback for the aborted-stream case: a record appeared 13.2 s after the abort, for the full run to the token limit. The generation id is known before the abort (it is the `id` of every chunk and the `x-generation-id` response header on streams).

(c) `usage` tokens x catalog prices: matched the gateway's own number exactly for all three non-streamed requests (difference 0 to 1.7e-21 USD, floating point noise), for plain requests with no cache, no tiers, no surcharge. It is not reliable in general: 18 of the app's 62 models have `input_tiers`/`output_tiers`, 11 have `varies_by_provider`, and cache reads/writes, reporting surcharges and web search have their own prices. Use it only as a last-resort estimate.

Paid requests made: 14.

### 1. Chat completions, non-streamed: where is the cost

Answer: yes. Cost in USD is inside the body, in two places, and the generation id is in two places.

- `choices[0].message.provider_metadata.gateway.cost` (string, USD), with siblings `marketCost`, `surchargeCost`, `gatewayCost`, `inferenceCost`, `inputInferenceCost`, `outputInferenceCost`, `generationId`, plus a large `routing` object.
- `usage.cost` (number, USD), `usage.market_cost`, `usage.gateway_cost`, `usage.is_byok`, `usage.cost_details.*` (all null or 0 for non-BYOK).
- Generation id: `id` (format `gen_<ulid>`) and top-level `generationId`.
- Response headers contain NO cost and no generation id for non-streamed requests. Header names seen: `access-control-*`, `cache-control`, `content-encoding`, `content-type`, `date`, `server`, `strict-transport-security`, `transfer-encoding`, `x-matched-path`, `x-vercel-cache`, `x-vercel-id`.
- Top-level keys: `id, object, created, model, choices, usage, system_fingerprint, generationId` (nano also `service_tier`).
- Token counts: `usage.prompt_tokens`, `usage.completion_tokens` (INCLUDES reasoning tokens), `usage.completion_tokens_details.reasoning_tokens`, `usage.prompt_tokens_details.cached_tokens`, `usage.cache_creation_input_tokens`.

Sample (gpt-5.4-nano, routing trimmed):
```json
{"id":"gen_01M9A0SBHAEXN1JMB058Z1FHXD","model":"openai/gpt-5.4-nano",
 "choices":[{"message":{"content":"Hi there friend","provider_metadata":{"gateway":{
   "cost":"0.00001095","marketCost":"0.00001095","surchargeCost":"0","gatewayCost":"0.00001095",
   "inferenceCost":"0.00001095","inputInferenceCost":"0.0000022","outputInferenceCost":"0.00000875",
   "generationId":"gen_01M9A0SBHAEXN1JMB058Z1FHXD"}}}}],
 "usage":{"prompt_tokens":11,"completion_tokens":7,"total_tokens":18,"cost":0.00001095,"is_byok":false,
   "completion_tokens_details":{"reasoning_tokens":0},"market_cost":0.00001095,"gateway_cost":0.00001095},
 "generationId":"gen_01M9A0SBHAEXN1JMB058Z1FHXD"}
```

### 2. Chat completions, streamed

Answer: usage and cost are in the final content-bearing chunk (the one with `finish_reason: "stop"`), which comes right before `data: [DONE]`. Usage is sent even WITHOUT `stream_options.include_usage` (observed: the no-option stream also ended with `usage` and `cost`). I did not find a case where the option changes anything; it is harmless to pass.

- Cost field in the final chunk: `choices[0].delta.provider_metadata.gateway.cost` and `usage.cost`; also `generationId` at chunk top level.
- Generation id: `id` is `gen_...` on EVERY chunk, including the first (`delta.role` chunk); header `x-generation-id` is also present on streamed responses (not on non-streamed ones).
- Reasoning models send many `delta.reasoning` chunks first (376 and 845 SSE events for a 3-word answer on qwen3.7-flash).

With `include_usage: true`, last three `data:` lines (long `routing` object elided as `...`):
```
data: {"id":"gen_01M9A0SSXS3CVD4J39TTASGRAJ","object":"chat.completion.chunk","model":"alibaba/qwen3.7-flash","choices":[{"index":0,"delta":{"content":" friend"},"finish_reason":null}]}
data: {"id":"gen_01M9A0SSXS3CVD4J39TTASGRAJ","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"provider_metadata":{"gateway":{"routing":{...},"cost":"0.00015853","marketCost":"0.00015853","surchargeCost":"0","gatewayCost":"0.00015853","inferenceCost":"0.00015853","generationId":"gen_01M9A0SSXS3CVD4J39TTASGRAJ"}}},"finish_reason":"stop"}],"usage":{"prompt_tokens":15,"completion_tokens":1216,"total_tokens":1231,"cost":0.00015853,"completion_tokens_details":{"reasoning_tokens":1210},"market_cost":0.00015853,"gateway_cost":0.00015853},"generationId":"gen_01M9A0SSXS3CVD4J39TTASGRAJ"}
data: [DONE]
```
Without `stream_options`: same shape. Last three lines were `...{"delta":{"content":"."}...}`, then the chunk with `delta.provider_metadata.gateway.cost: "0.00036211"` and `usage` (`completion_tokens: 2782`, `cost: 0.00036211`), then `data: [DONE]`.

### 3. Generation lookup

Answer: `GET https://ai-gateway.vercel.sh/v1/generation?id=<gen_id>` (path and parameter confirmed by the docs page https://vercel.com/docs/ai-gateway/sdks-and-apis/rest-api and by the runs). It answers 404 right after the request, then 200. Observed time to first 200, measured from the end of the response/stream, for 10 lookups: 9.0, 7.7, 9.5, 10.2, 11.3, 9.7, 15.7, 9.1, 10.4 and 13.2 s (the last one is the abort case); range 7.7 to 15.7 s, none needed more than 16 s. Polling every about 0.8 s (the 500 ms sleep plus request time). The body of the 404 was not captured; the docs say `Usage event not found` and tell clients to treat it as "not yet".

Full JSON (gpt-5.4-nano, non-streamed):
```json
{"data":{"id":"gen_01M9A0SBHAEXN1JMB058Z1FHXD","total_cost":0.00001095,"market_cost":0.00001095,
 "surcharge_cost":0,"gateway_cost":0.00001095,"upstream_inference_cost":0,"usage":0.00001095,
 "created_at":"2026-12-08T05:07:26.000Z","model":"openai/gpt-5.4-nano","is_byok":false,
 "provider_name":"openai","streamed":false,"finish_reason":"stop","latency":968,"generation_time":968,
 "tokens_prompt":11,"tokens_completion":7,"native_tokens_prompt":11,"native_tokens_completion":7,
 "native_tokens_reasoning":0,"native_tokens_cached":0,"native_tokens_cache_creation":0,"billable_web_search_calls":0}}
```
Notes:
- The response is wrapped in `data`.
- There is NO user field and no tags in the lookup (see 8).
- Token semantics differ from the answer's `usage`: in the lookup `tokens_completion` EXCLUDES reasoning (qwen: 6, with `native_tokens_reasoning` 1014), while `usage.completion_tokens` in the answer INCLUDES it (1020).
- Only the number of completed generations is looked up; the docs say a request that fails before returning metadata is not in it.

### 4. `POST /v1/responses`

Answer: cost is present in both modes; usage has tokens but no cost field.

Non-streamed:
- Cost: top-level `provider_metadata.gateway.cost` (string USD; also `marketCost`, `surchargeCost`, `gatewayCost`, `inferenceCost`, `generationId`). Sample: `"cost":"0.00018167"`.
- Usage: `usage.input_tokens`, `usage.output_tokens` (includes reasoning), `usage.total_tokens`, `usage.input_tokens_details.{cached_tokens,cache_write_tokens}`, `usage.output_tokens_details.reasoning_tokens`. No cost in `usage`.
- Id: `id` = `gen_01M9A0V064CP025EBMP1ZFTX1M` (a gateway generation id, not `resp_...`); the lookup accepted it. No generation id header on non-streamed responses.

Streamed:
- Events are named SSE events (`event: response.created`, `response.in_progress`, ..., `response.output_text.delta`, `response.content_part.done`, `response.output_item.done`, `response.completed`). The terminal event is `response.completed` (no `[DONE]` line was captured as the last of three events; the last event of the stream was `response.completed`).
- Cost: `response.completed` -> `response.provider_metadata.gateway.cost` = `"0.0001688"`; `response.usage` has tokens (`output_tokens` 1295, reasoning 1289) and no cost.
- Id: `response.id` in every event that carries a response (first `response.created`) = `gen_01M9A0VFQNPGQKZRJBY6403YZK`; header `x-generation-id` also present.

### 5. Cursor path

Answer: the docs describe it (https://vercel.com/docs/ai-gateway/coding-agents/cursor): base URL `https://ai-gateway.vercel.sh/cursor/v1`. Per the docs, Cursor 3.14.x sends flat tool definitions whose `type` is not `function`, and newer builds send Responses-shaped bodies (`input` instead of `messages`) to `/chat/completions`; `/cursor/v1` normalizes both into standard Chat Completions, every other path falls through to `/v1`. Pointing Cursor at bare `/v1` returns a 400 on `tools.0.type`.

Probes (qwen3.7-flash, `max_tokens` 32 / `max_output_tokens` 64):

| Body | `/cursor/v1/chat/completions` | `/v1/chat/completions` |
|---|---|---|
| `messages` + flat tool `{type:"function", name, description, parameters}` | 200 | 400 |
| Responses-shaped `{model, input, max_output_tokens}` | 200 | 400 |

Errors from `/v1/chat/completions`:
- flat tool: `{"error":{"message":"Invalid input: expected object, received undefined","type":"invalid_request_error","param":"tools.0.function","code":"invalid_request_error"}}`
- Responses-shaped: `{"error":{"message":"Invalid input: expected array, received undefined","type":"invalid_request_error","param":"messages","code":"invalid_request_error"}}`

The cursor path answered with a standard `chat.completion` object (`object: "chat.completion"`), with the same cost fields as in 1 (`choices[0].message.provider_metadata.gateway.cost` "0.00009145", `usage.cost`, `generationId`). Not tested: the exact `type` value Cursor sends for flat tools (the docs say "isn't function"; I sent `"function"` without a `function` key), streaming on the cursor path, and a real tool call.

### 6. Client abort

Answer: aborting the client fetch does NOT stop the upstream generation, and a record DOES appear in the lookup, for the full run.

Setup: qwen3.7-flash, `stream: true`, `max_tokens: 400`, "Count from 1 to 300, one number per line". The client aborted 5.37 s after the request after reading 4 content chunks (125 SSE events, 0 usage events seen). The id (`gen_01M9A0WR72YT4J7WE5SFPP4F31`) was known from the first chunk and the `x-generation-id` header.

Lookup (first 200 at 13.2 s after the abort):
```json
{"data":{"id":"gen_01M9A0WR72YT4J7WE5SFPP4F31","total_cost":0.00010238,"market_cost":0.00010238,
 "streamed":true,"finish_reason":"length","latency":926,"generation_time":8291,
 "tokens_prompt":24,"tokens_completion":405,"native_tokens_completion":405,"native_tokens_reasoning":377}}
```
So: 405 completion tokens (about 377 reasoning plus the content), `finish_reason: length`, generation time 8.3 s > the 5.4 s at which the client left. The gateway kept consuming the upstream until `max_tokens`, and the full cost was debited. A client that aborts must still be charged; since the stream's last chunk was never read, the amount has to come from the lookup (or from counting what the client received, which would under-bill).

### 7. Parameter names on the reasoning model

Answer: on `openai/gpt-5.4-nano` both `max_tokens: 64` and `max_completion_tokens: 64` are accepted (200, no error) through `/v1/chat/completions`. The prompt was trivial, so reasoning tokens were 0 in both and neither truncated anything; I did not test a case where the reasoning budget starves the answer.

`usage` for reasoning tokens: `usage.completion_tokens_details.reasoning_tokens`, and they ARE included in `usage.completion_tokens`. Evidence: qwen3.7-flash `completion_tokens: 1020`, `reasoning_tokens: 1014`; deepseek-v4-flash `completion_tokens: 64`, `reasoning_tokens: 62`, `finish_reason: length` (the answer was only "Hello").

Finding that matters for cost control: `max_tokens` is not a dependable cap on qwen3.7-flash. With `max_tokens: 64` the non-streamed answer used 1020 completion tokens and the two streams 1216 and 2782, and the header test 1682, all `finish_reason: stop`. With `max_tokens: 400` (abort test) it stopped at 405 with `finish_reason: length`. The cause was not investigated. deepseek-v4-flash did respect 64.

### 8. `ai-reporting-user: spike-user`

Answer: accepted without error (200). It is NOT echoed in the lookup (no user field), but it changes the bill: the response and the lookup show a surcharge.

- Answer: `gateway.cost "0.00021911"` (inference), `surchargeCost "0.000075"`, `reportingTagWriteCost "0.000075"`, `gatewayCost "0.00029411"`; `usage.surcharge_cost 0.000075`, `usage.reporting_tag_write_cost 0.000075`, `usage.gateway_cost 0.00029411`.
- Lookup: `total_cost 0.00029411`, `market_cost 0.00021911`, `surcharge_cost 0.000075`.
- Consequence: for a reporting header the amount the gateway debits is `gatewayCost` (= `total_cost`), not `cost`. This is roughly 34% on this very cheap request; a fixed per-request fee. Without the header `surchargeCost` is "0" in every other request.

### 9. Catalog (`GET https://ai-gateway.vercel.sh/v1/models`, no key)

Answer: 531 entries under `data`; prices are STRINGS in USD PER TOKEN (not per million): `"input":"0.00000025"` means $0.25 per million. All 62 gateway ids found in `lib/ai/providers.ts` are in the catalog with `type: "language"` and with both `pricing.input` and `pricing.output`. Missing or unpriced: none. (The regex picked every `languageModel("...")` literal in the file, including image-capable ones such as `google/gemini-3-pro-image`, `google/gemini-nano-banana-2.1`; they all have token prices as language models.)

One entry in full (`google/gemini-3.1-flash-lite`):
```json
{"id":"google/gemini-3.1-flash-lite","object":"model","owned_by":"google","name":"Gemini 3.1 Flash Lite",
 "context_window":1000000,"max_tokens":65000,"type":"language","zdr":"some","no_training":"all",
 "tags":["reasoning","tool-use","implicit-caching","file-input","vision","web-search","structured-output"],
 "regions":["eu","us"],"supported_specifications":["v2","v3","v4"],
 "modalities":{"input":["text","image","pdf"],"output":["text"]},
 "supported_parameters":["max_tokens","temperature","stop","tools","tool_choice","reasoning","include_reasoning","response_format","structured_outputs"],
 "reasoning_options":[{"type":"toggle"},{"type":"effort","values":["minimal","low","medium","high"]}],
 "pricing":{"input":"0.00000025","output":"0.0000015","input_cache_read":"0.00000003",
   "web_search":"14","maps_search":"14","audio_input_token_cost":"0.0000005",
   "service_tiers":{"priority":{"input":"0.00000045","output":"0.0000027","input_cache_read":"0.000000045"},
                    "flex":{"input":"0.000000125","output":"0.00000075","input_cache_read":"0.0000000125"}},
   "regional":{"eu":{"input":"0.000000275","output":"0.00000165","input_cache_read":"0.0000000275"},
               "us":{"input":"0.000000275","output":"0.00000165","input_cache_read":"0.0000000275"}}}}
```
All `pricing` keys seen across the 531 models: `input, output, varies_by_provider, input_cache_read, input_cache_write, input_tiers, output_tiers, input_cache_read_tiers, input_cache_write_tiers, regional, video_duration_pricing, web_search, fast, transcription_duration_cost_per_second, speech_input_character_cost, image, image_dimension_quality_pricing, video_token_pricing, realtime_session_duration_cost_per_second, speech_output_cost_per_second, maps_search, audio_input_token_cost, service_tiers, audio_output_token_cost, request, peak_pricing, realtime_client_message_cost`. `web_search` is in dollars per 1000 requests (e.g. "14" -> $14 per 1000), not per token (the docs call it cost per search request; I did not verify the unit with a call).

Complications for a price table among the app's 62 models:
- 18 have `input_tiers`/`output_tiers` (token-count tiers: e.g. `spacexai/grok-4.7` $2/M up to 200,001 tokens, $4/M above; `openai/gpt-5.6-sol` $4/M up to 272,000, $8/M above; includes `alibaba/qwen3.7-flash`, `anthropic/claude-haiku-5.5`, `google/gemini-3.1-pro-preview`).
- 11 have `varies_by_provider: true` (the price depends on which provider serves it: `deepseek/*`, `moonshotai/*`, `zai/glm-5.3`, `minimax/minimax-m3.1-flash`, `xiaomi/mimo-v2.6-pro`, `openai/gpt-5.6-sol`, `openai/gpt-5.5`).
- Cache read/write prices are separate keys, so a price table that uses only `input` and `output` is wrong for cached requests. Regional and service-tier prices are in `regional` and `service_tiers`.

### 10. Computed cost vs the gateway's number (non-streamed, Q1 requests)

Computed = `prompt_tokens` x catalog `input` + `completion_tokens` x catalog `output`. Gateway = `usage.cost` / lookup `total_cost`.

| Model | prompt / completion tokens | catalog in / out per token | Computed USD | Gateway USD (answer = lookup) | Difference |
|---|---|---|---|---|---|
| openai/gpt-5.4-nano | 11 / 7 | 0.0000002 / 0.00000125 | 0.00001095 | 0.00001095 | 1.7e-21 (float noise) |
| alibaba/qwen3.7-flash | 15 / 1020 | 0.00000003 / 0.00000013 | 0.00013305 | 0.00013305 | 0 |
| deepseek/deepseek-v4-flash | 10 / 64 | 0.00000013 / 0.00000026 | 0.00001794 | 0.00001794 | 0 |

The same holds for the header request: 15 x 3e-8 + 1682 x 1.3e-7 = 0.00021911 = `cost` (the inference part), but the debited amount was 0.00029411 because of the surcharge in 8. Limits of this check: tiny prompts, no cache, below every tier threshold, three models; it says nothing about long-context tiers, cache reads or writes, provider-dependent prices, or web search.

### What did not work / not observed

- The body of a lookup 404 was not recorded (only status codes).
- The `[DONE]` line was not captured for the responses stream (the stream ends with `response.completed`).
- Cursor path: streaming and a real tool call were not tested; the exact flat-tool `type` value Cursor sends was not determined (used `"function"` without the `function` object, which `/v1` rejects with 400 and `/cursor/v1` accepts).
- gpt-5.4-nano produced 0 reasoning tokens on the trivial prompt, so a nano-specific reasoning-token count was not observed (reasoning counting was observed on qwen and deepseek).
- Cause of qwen3.7-flash ignoring `max_tokens: 64` not investigated.
- Two requests with 400 answers (plain `/v1` with flat tools, plain `/v1` with `input` body) were counted as paid although they probably were not billed.
- Nothing was read or printed from `.env.local`; the script never logs request headers or the key.

## BYOK addendum

The spike measured only non-BYOK models. For a generation served with the gateway team's own
provider key (`anthropic/claude-haiku-4.5`, routing removed) the gateway reports zero cost and
puts the real amount in the market fields:

- Chat answer and last stream chunk, `provider_metadata.gateway`:
  `{"cost":"0","marketCost":"0.000029","surchargeCost":"0","gatewayCost":"0","generationId":"gen_..."}`;
  `usage`: `{"prompt_tokens":9,"completion_tokens":4,"total_tokens":13,"cost":0,"is_byok":true,"cost_details":{"upstream_inference_cost":0.000029,"upstream_inference_prompt_cost":0,"upstream_inference_completions_cost":0},"market_cost":0.000029}`.
- Responses: top-level `provider_metadata.gateway` is the same object; `usage` has no cost fields.
- `GET /v1/generation?id=`: `{"total_cost":0,"market_cost":0.000718,"gateway_cost":0,"surcharge_cost":0,"upstream_inference_cost":0.000718,"usage":0,"is_byok":true}`.
- A non-BYOK generation (`openai/gpt-5.4-nano`): `total_cost`, `market_cost` and `gateway_cost` are equal and `upstream_inference_cost` is 0.

So `cost`/`gatewayCost` alone under-bill BYOK to zero; the API bills the highest of the amounts present.

Cache measurement (the market figure already carries cache discounts):

- `openai/gpt-5.4-nano` (not BYOK), 13 369 prompt tokens: first call `cost = marketCost = gatewayCost = 0.00268005`; second call with 13 056 cached tokens `cost = marketCost = gatewayCost = 0.00032997`.
- `anthropic/claude-haiku-4.5` (BYOK), 15 166 prompt tokens: cache write `cost 0`, `marketCost = upstream_inference_cost = 0.0189755`; cache read `cost 0`, `marketCost = upstream_inference_cost = 0.0015438`.

## Web search addendum (2026-12-08)

Dictator TG (built on Hermes Agent) sent `/v1/responses` with a hosted `{"type":"web_search"}` tool and got 400. Probes through the gateway with the gateway key, about $0.6 in all, one Russian weather question each:

| Model, request | Searches | Cap honoured | Input tokens | Cost reported |
|---|---|---|---|---|
| `openai/gpt-6-luna`, `tools:[{type:"web_search"}]` | 1 | yes (`max_tool_calls: 1` gave 1) | 4 779 (8 700 in a streamed run) | $0.0106, of it $0.010 the search; `provider_metadata.gateway.billableWebSearchCalls: 1` |
| same, `stream: true` | 1 | yes | 8 700 | cost in `response.completed` `provider_metadata.gateway`; `x-generation-id` header present |
| `google/gemini-3.5-flash` | 6 (4 with `max_tool_calls: 1`) | **no** | 24 | $0.097 with 6 billable; the capped run reported no billable calls though `groundingMetadata.webSearchQueries` had 4 |
| `spacexai/grok-4.7`, `max_tool_calls: 2` | 10 | **no** | 202 482 | **$0.43** for one question |
| `anthropic/claude-sonnet-5.5`, `{type:"web_search"}` | 0 | n/a | 47 | ignored silently; the model said it had no web access |
| same, `{type:"web_search_20250305", name:"web_search", max_uses:1}` | 1 | yes | 12 383 | `cost` 0 (BYOK), `marketCost` $0.036 |
| `openai/gpt-6-luna`, chat `web_search_options: {}` | 0 | n/a | 30 | ignored silently |

Catalog: `pricing.web_search` is dollars per 1000 calls (`openai/*` "10", `google/gemini-3.5-flash` "14", `spacexai/grok-4.7` "5"); 129 of 531 models have it. The reported `cost` of the luna run is the token cost (`inferenceCost` $0.000646) plus 1 x $10/1000, which confirms the unit.

Replay: sending the first answer's `output` back as `input` (with `store: false`) is 400 from the gateway when it contains the `web_search_call` item (`No tool output found for function call ws_…`, an `AI_APICallError`); the same input without that item is 200. Hermes keeps history as messages and function calls and does not replay `*_call` items of server-side tools.

Prompt re-reads (review question): `openai/gpt-6-luna`, a unique uncacheable prompt of 101 512 input tokens on its own; the same prompt with `max_tool_calls: 3` and a question needing three searches gave 117 989 input tokens, 4 `web_search_call` items (`action.type: search`), `billableWebSearchCalls: 3`, cost $0.0447. The prompt is billed once per request, not once per search; each search added about 4 000 to 5 500 tokens, inside the 24 000 the hold allows.

What the public API does with it: see `docs/plans/2026-12-08-public-api-web-search-on-v1-responses-for-openai-m.md`.

## Client-run tools addendum (2026-12-08)

From 2026-12-08 (evening) the API uses a deny-list instead of an allow-list: an unknown tool type is passed, because the gateway drops a type it does not know (probed on `openai/` models only; other providers were not probed).

Dictator TG (on Hermes Agent) sends `/v1/responses` with `{"type": "namespace", "tools": [...]}`, which was refused as a hosted tool. Probes through the gateway with `openai/gpt-6-luna`, `store: false`:

| Tool | Answer | Output items | Cost reported |
|---|---|---|---|
| `namespace` of one function | 200 | `function_call` with `namespace: "weather"` | tokens only |
| `namespace` with `defer_loading` + `{type: "tool_search"}` | 200 | `tool_search_call`, `tool_search_output`, `function_call` | $0.0000749, tokens only |
| replay of the above with `function_call_output` (with and without the tool_search items) | 200 | `message` | tokens only |
| `custom` | 200 | `custom_tool_call` | $0.0000151 |
| `apply_patch` | 200 | `apply_patch_call` | $0.0000784 |
| `shell` (no `environment`) | 200 | `shell_call` | $0.0000414 |
| `shell` with `environment: {type: "container_auto"}` | 500 (the gateway's type validation) | — | — |
| `local_shell` | 400 "no longer supported" | — | — |
| `computer_use_preview`, an invented `type` | 200 | the tool is dropped silently (11 and 8 input tokens) | tokens only |
| `code_interpreter` | 200 | `code_interpreter_call` | $0.000186: the tokens only, no container fee |
| `image_generation` (low, 1024x1024) | 200 | `image_generation_call` | $0.000194: the tokens only, no image fee |

So tools the client runs cost what their definitions and calls cost in tokens, which the estimate already counts (it serialises the whole body, tools included), and they are allowed. Tools the provider runs are refused: the gateway's reported cost did not carry the container or image fee, so even charging after the fact would not recover it. An unknown `type` stays refused although the gateway drops it today: a hosted tool the gateway learns later would otherwise be served with its fee unpriced. (superseded 2026-12-08: deny-list)

## Prompt caching addendum (2026-12-13)

Why: 30 days of gateway metrics showed 0% cache on Anthropic requests that came through API keys (882 000 input tokens, all billed uncached), while the chat, which sends `providerOptions.gateway.caching: "auto"`, cached. Probes with the gateway key, about $0.05 in all: a system prompt of about 10 400 tokens unique per probe, `Say OK.` as the user message, each request sent twice, 2.5 s apart. Plan: `docs/plans/2026-12-13-prompt-caching-measure-it-turn-it-on-for-the-publi.md`.

### Raw HTTP (what the public API forwards), `anthropic/claude-haiku-5.5` (BYOK)

| Route, what was added to the body | 1st request | 2nd request |
|---|---|---|
| `/v1/chat/completions`, nothing | no write, `market_cost` $0.0010455 | no read, same cost |
| `/v1/chat/completions`, `providerOptions: {gateway: {caching: "auto"}}` | write 10 430, $0.0013062 (1.25x) | **read 10 430, $0.0001067** (10x cheaper) |
| same, `stream: true` | write 10 433 | read 10 433 (usage in the last chunk) |
| `/v1/chat/completions`, top-level `caching: "auto"` | **ignored**: no write | no read |
| `/v1/chat/completions`, client `cache_control: {type: "ephemeral"}` on the system content part | write 10 425 | read 10 425 |
| `/v1/chat/completions`, `caching: "auto"` + `sessionId` in `providerOptions.gateway` | write | read |
| `/cursor/v1/chat/completions`, `providerOptions.gateway.caching: "auto"` | write 10 431 | read 10 431 |
| `/v1/responses`, nothing | no write | no read |
| `/v1/responses`, `providerOptions.gateway.caching: "auto"` | write 10 430 | read 10 430 |
| same, `stream: true` | write 10 433 | read 10 433 |
| same, the system text in `instructions` instead of `input` | write 10 434 | read 10 434 |
| `/v1/responses`, top-level `caching: "auto"` | write 10 432 | read 10 432 |
| `/v1/responses`, top-level `caching: "auto"`, `cache_ttl: "1h"` | write 10 435 | read 10 435 (the lifetime is not visible in this usage shape) |

So `providerOptions.gateway.caching: "auto"` in the body is the one switch that works on all three routes, streamed or not. Top-level `caching` works only on Responses.

Usage fields over raw HTTP:

- Chat shape: `usage.prompt_tokens` is the whole prompt (uncached + read + written); the read is `usage.prompt_tokens_details.cached_tokens`; the write is `usage.cache_creation_input_tokens` (top level of `usage`, not inside the details).
- Responses shape: `usage.input_tokens` is the whole prompt; the read is `usage.input_tokens_details.cached_tokens`; the write is `usage.input_tokens_details.cache_write_tokens`.
- The reported cost follows the cache: a write is billed at 1.25x the input price and a read at 0.1x (`usage.market_cost` for this BYOK model, `usage.cost` otherwise). The charge needs no change.

`openai/gpt-6-luna` (implicit cache), `/v1/chat/completions`, a 7 300-token prompt: the first request reports `cache_creation_input_tokens: 7303` and costs $0.000916 (**$0.125 per million: OpenAI bills the write at 1.25x too**, with or without `caching: "auto"`), the second reports `cached_tokens: 7303` and costs $0.00008. So the highest price an input token can cost is the cache-write price, not the input price, for OpenAI already today.

### Through the AI SDK (`ai` 7, the gateway provider), for the chat

One-hour lifetime, `anthropic/claude-haiku-5.5`:

| Request | 1st | 2nd |
|---|---|---|
| `instructions: {role: "system", content, providerOptions: {anthropic: {cacheControl: {type: "ephemeral", ttl: "1h"}}}}`, no `caching` | write 10 425, all `ephemeral_1h_input_tokens`, $0.0020881 (**2x**) | read 10 425, $0.0001074 |
| same plus `providerOptions.gateway.caching: "auto"` | write: 10 429 one-hour + 7 five-minute (both kinds of marker coexist) | read 10 436 |
| string `instructions`, the 1h marker on the user message | write 10 429 one-hour | read 10 429 |
| `caching: "auto"` only | write 10 430 five-minute, $0.0013062 | read 10 430 |

`instructions` accepts a system message object at runtime. `providerMetadata.anthropic.usage.cache_creation` splits a write into `ephemeral_5m_input_tokens` and `ephemeral_1h_input_tokens`. `usage.inputTokenDetails` has `noCacheTokens`, `cacheReadTokens`, `cacheWriteTokens`. `providerMetadata.gateway.routing` has `finalProvider`, `clientSessionIdSource` (`fingerprint` when we send no session id) and `affinity` (`{}` on a first request, `{pinned: true, pinnedProvider}` after).

Turning tools off for one step (two tools, the same request after two warm-up runs):

| Model | `toolChoice: "none"` | `activeTools: []` (what `prepareFinalStep` does today) |
|---|---|---|
| `anthropic/claude-haiku-5.5` | read 11 241 of 11 245: **cache kept** | read 0, **write 10 450**: the whole prompt is written again (input 10 454: the tools block is gone) |
| `openai/gpt-6-luna` | read 7 597 of 7 672: cache kept | read 0, write 7 313 |
| `google/gemini-3.8-flash` | input 8 393 against 8 739 with tools: the tools are dropped as with `activeTools: []`, read 0 | read 4 077 of 8 393 (it shares the prefix the `none` request had just made) |

So `toolChoice: "none"` keeps the cache on Anthropic and OpenAI and changes nothing on Gemini, where the tools are removed either way. Gemini's implicit cache returned about half of an identical 8 700-token prompt (4 056 read), never all of it.

### Follow-up probes after review (same day)

Every provider family the API can serve accepts the body as it is forwarded now. One request to `/v1/chat/completions` and one to `/v1/responses`, each with `providerOptions: {gateway: {caching: "auto"}}`, answered 200 for: `google/gemini-3.5-flash-lite`, `spacexai/grok-4.3`, `deepseek/deepseek-v4-flash`, `moonshotai/kimi-k3-fast`, `alibaba/qwen3.8-flash`, `meta/muse-spark-1.3`, `mistral/mistral-large-4`, `zai/glm-5.3`, `minimax/minimax-m3.1-flash`, `xiaomi/mimo-v2.6-pro`, `perplexity/sonar` (and `anthropic/`, `openai/` above).

Which forms of a longer cache lifetime a client can reach over raw HTTP (`anthropic/claude-haiku-5.5`, the 10 400-token prompt, no `caching` from us):

| What the client sends | Result |
|---|---|
| `cache_control: {type: "ephemeral", ttl: "1h"}` on a content part | honoured: write 10 427 at **$0.0020885 (2x)** |
| the same `cache_control` on the message object | honoured: write 10 428, $0.0020887 (2x) |
| camelCase `cacheControl: {…, ttl: "1h"}` on a content part | ignored: no write, plain price |
| `providerOptions: {anthropic: {cacheControl: {…, ttl: "1h"}}}` on a message | ignored: no write, plain price |
| `openai/gpt-6-luna`, `prompt_cache_retention: "24h"`, chat and Responses | accepted; the write costs the same 1.25x as without it ($0.000916 for 7 307 tokens) |

So the only way to a 2x write is the snake-case `cache_control.ttl`, at any level, which the API now removes.
