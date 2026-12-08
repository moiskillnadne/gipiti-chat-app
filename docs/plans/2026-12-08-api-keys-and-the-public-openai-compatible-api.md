---
date: 2026-12-08
status: done
session: c90625d5-a148-4c57-85b7-d48671f4e107
---

# API keys and the public OpenAI-compatible API

## Context

A user of GIPITI wants to spend the account's balance outside the website: in Cursor,
Dictator by Telegram, Cline, Open WebUI, n8n, or a script. This plan adds API keys that a
user issues in the account, and a public API in the OpenAI format that accepts such a key,
forwards the request to Vercel AI Gateway and charges the same balance the chat uses. One
account, one balance; the chat is unchanged.

Requirements, the owner's decisions of 2026-12-07 and the chosen mockups are in
`docs/plans/api-keys/requirements.md` (section 7) and `docs/plans/api-keys/mockups.html`.
This plan is how to build them. Decisions that shape it:

| Decision | Value |
|---|---|
| Who may use the API | verified email and a positive balance; no card payment or subscription needed |
| Price | provider cost x 1.5 (`API_USAGE_MARKUP`), the chat stays at x 2 |
| First version | `GET /models`, `POST /chat/completions`, `POST /responses`, the Cursor path; text models only |
| Address | `https://api.gipiti.ru/v1`, connected by the owner after the code is done; until then the same handlers answer at `https://gipiti.ru/api/public/v1` |
| Key | `sk-gipiti-` + 40 base62 + 6 checksum characters; only its SHA-256 is stored; shown once |
| Protection | password to create a key; monthly spend limit per key (optional, 1 000 RUB suggested); optional expiry; 10 active keys; email on a new key; password reset by email and "log out everywhere" revoke all keys |
| Rollout | flag `isApiKeysEnabled`, off by default, testers first; open to all after Vercel answers about its AUP and the offer is updated |
| Screens | entry: card on `/subscription` (no sidebar item); list: strict list; create: with limits; spend: filter in the usage table only |
| Merges | as in Phase 5: a PR that does not change production behaviour is merged after green CI and the `review` agent; a PR marked **[owner]** waits for "Да, влить" |
| Spike | approved: 10 to 20 real requests to the gateway from a local script |

## Approach

A thin proxy to the gateway's HTTP interface, not a second translation through the AI SDK:
the gateway already normalises Cursor's bodies, Responses and (later) the Anthropic format.
The chat handlers are not reused (they are tied to a chat row, UI messages, the GIPITI
system prompt and the app's tools). What is reused: `chargeUsage`
(`server/modules/billing/balance.ts`), the turn slots (`turn-slots.ts`), the FX and
balance reads, `authenticateCredentials` for the password check, the email sender pattern
(`server/modules/email/send-password-changed.ts`), the limiter pattern
(`server/http/rate-limit.ts`), the flag pattern (`server/flags.ts`, `isTopupEnabled`).

One request through the public API:

1. Read the key from `Authorization: Bearer`. Check shape and checksum without the
   database, then find the row by hash. Wrong or unknown key: 401, counted against a
   per-IP limiter.
2. Key not revoked and not expired; flag on for the owner of the key; email verified.
3. Limiters per key and per account; a turn slot of a new kind `api` (own limit, so key
   traffic never takes the web chat's slots).
4. Budget check, fail-closed: a `Balance` row and an FX rate must exist (the chat charges
   nothing in that case; the API refuses). Worst-case cost = estimated input tokens x
   input price + `max_tokens` x output price, x FX x 1.5. It must fit the spendable
   balance minus the estimates of the account's requests still in flight (a Redis hold,
   so N parallel requests cannot each spend the whole balance), and the rest of the key's
   monthly limit. `max_tokens` missing or too large is lowered to what the budget pays
   for; if that is below a small floor, 402.
5. Replace the short model id with the gateway id (the stream's usage is not forced: the
   gateway sends it anyway, see the spike), forward, and pipe the answer back unchanged.
6. Charge after the answer, also when the client went away mid-stream (the upstream is
   read to its end inside `after()`), with the key's id on the `Transaction` row. Release
   the hold and the slot after the charge.

Code layout (`server/modules/` may not import `next`, so the route files stay thin and
pass `after` in):

- `server/modules/api-keys/`: key format, hashing, queries, the services
  (`createApiKey`, `listApiKeys`, `updateApiKey`, `revokeApiKey`, `revokeAllApiKeys`),
  access rule, policy constants.
- `server/modules/public-api/`: key authentication, model resolution, price table,
  cost estimate, budget check and holds, stream usage reader, OpenAI-format errors, the
  request handlers (plain `Request` in, `Response` out).
- `server/integrations/ai-gateway/`: the raw HTTP client (`AI_GATEWAY_API_KEY`, the
  per-user `ai-reporting-user` header) and the catalog fetch
  (`https://ai-gateway.vercel.sh/v1/models`, today only read by
  `scripts/fetch-gateway-models.ts`).
- `app/api/public/v1/{models,chat/completions,responses}/route.ts` and
  `app/api/public/cursor/v1/chat/completions/route.ts`, `maxDuration = 800`.
- `server/api/v1/me/api-keys/` (contract, router) and `server/api/v1/api-models/` for the
  management endpoints, which take a session (cookie or session token), never an API key.
- `app/api-keys/` (page, `_components/`, `_lib/` loader with `createServerCaller()`),
  `app/api-keys/docs/` for the instructions and price page.

## Order of work

Linear: one issue in team `GIPITI` for the feature; its id goes in every commit and PR
title. Each PR is cut from `origin/main` with base `main`. Roles: a Sonnet subagent
writes the code from a brief, the `review` agent on Opus criticises the diff, the main
session writes briefs, runs the checks, reads the diff last and opens the PR.

### Step 0. Spike (no application code)

A throwaway script in the scratchpad, run with `--env-file=.env.local` (the file is not
read), on the cheapest models. Findings go to `docs/plans/api-keys/spike-findings.md`.
Questions:

1. Does a raw `POST /v1/chat/completions` answer carry the request's cost, streamed
   (with `stream_options.include_usage`) and not streamed? Which field?
2. `GET /v1/generation?id=`: which fields, how long until it stops answering 404.
3. The same two for `POST /v1/responses`.
4. Does `/cursor/v1/chat/completions` accept a Cursor-shaped body that `/v1` refuses?
5. After the client aborts: does the upstream keep generating, and is usage still
   obtainable?
6. Catalog coverage: does every visible text model of `lib/ai/models.ts` have input and
   output prices in the catalog? Cached-input and reasoning prices?
7. `max_tokens` against `max_completion_tokens` on reasoning models.

The answer picks the cost source for step 6 above, in this order of preference: the cost
in the answer; the `generation` lookup with retries inside `after()`; tokens x the price
table. The plan below holds for all three; only `charge-api-usage.ts` differs. If the
spike shows that none of the three gives a trustworthy cost, the work stops and the
owner is asked.

**Outcome (2026-12-08):** the cost is in the answer itself, in every mode, so the first
source is used; details and the decisions taken from the spike are in
`docs/plans/api-keys/spike-findings.md`. Two things differ from the text above: the
`ai-reporting-user` header is not sent (it costs $0.000075 per request), and the answer
is not piped back fully unchanged: the gateway's cost and routing metadata are removed
from it. A third: `stream_options.include_usage` is not forced, because the gateway sends
usage and cost in the last chunk without it.

### PR 1. Keys: table, module, flag

> Note: the plan said `0052_api_key.sql`; main has moved on (`0052_chat_model_id`,
> `0053_voice_session`), so the migration is `0054_api_key.sql` and PR 4 is `0055_transaction_api_key.sql`.

- Migration `0054_api_key.sql` + journal entry, `apiKey` in `server/db/schema.ts`:
  `id`, `user_id` (cascade), `name` varchar(64), `key_hash` (unique), `key_prefix`,
  `key_last4`, `spend_limit_minor` bigint null, `expires_at` null, `created_at`,
  `last_used_at` null, `revoked_at` null, `revoked_reason` varchar(32) null; index on
  `user_id`.
- `server/modules/api-keys/`: `key-format.ts` (generate with `crypto.randomBytes`,
  parse, CRC32 checksum), `hash-key.ts`, `policy.ts` (`MAX_ACTIVE_API_KEYS = 10`,
  `LAST_USED_WRITE_INTERVAL_MS`), `queries/`, and the services. `createApiKey` counts
  and inserts under a lock on the user's row, so two parallel creates cannot pass 10.
- `isApiKeysEnabled` in `server/flags.ts` (copy of `isTopupEnabled`, default false) and
  in `app/.well-known/vercel/flags/route.ts`.
- Unit tests (format, checksum, policy) and integration tests (create, limit, revoke,
  hash lookup, cascade).

### PR 2. Management endpoints on v1

- `GET /me/api-keys` -> `{ items, access, limits: { maxKeys }, baseUrl, summary }`.
  A key on the wire: `{ id, name, displayKey, status (open enum: active, revoked,
  expired), spendLimit (Money | null), spentThisMonth (Money | null: null when the owner has no balance row), expiresAt, createdAt,
  lastUsedAt, revokedAt }`. `access.state` (open enum): `available`,
  `email_not_verified`, `no_balance`, `disabled`.
- `POST /me/api-keys` `{ name, spendLimitMinor?, expiresAt?, password }` -> 201
  `{ key, secret }`; the only response that ever carries the full key. The password goes
  through `authenticateCredentials` (its login limits apply). Refusals: 403 with
  `data.reason` `api_keys_unavailable`, `email_not_verified`, `no_balance`,
  `invalid_password`; 409 `api_key_limit_reached` with `data.limit`.
- `PATCH /me/api-keys/{keyId}` (name, limit, expiry), `DELETE /me/api-keys/{keyId}`
  (revoke; repeat is 204; another user's key is 404).
- `sendApiKeyCreatedEmail` + template in `server/modules/email/`.
- A limiter for key creation in `server/http/rate-limit.ts`.
- `spentThisMonth` is zero until PR 4 gives `Transaction` its key column; the field is
  in the contract from the start.
- `pnpm api:spec`, `caller-access-http.test.ts` rows, unit and integration tests. The
  texts for the new codes in `messages/ru.errors.json` move to PR 7, the web PR that
  shows them. The "new key" email is sent from the router inside `after()`, not by
  `issueApiKey`, so a slow mail service cannot hold back the response with the secret.

### PR 3. Password reset and "log out everywhere" revoke all keys **[owner]**

- `revokeAllApiKeys(userId, reason, tx)` called inside the transactions of
  `revokeAllAuthSessions` (`server/modules/auth/queries/auth-sessions.ts`) and of
  `updateUserPassword` (`server/modules/users/queries/update-user-password.ts`).
  `updateUserPassword` also serves `changePassword`, which must not revoke keys. As built,
  `updateUserPassword` revokes by default and takes an optional `shouldKeepApiKeys`
  (default `false`) that only `changePassword` sets to `true`: the reset call's exact
  shape `{ userId, hashedPassword }` is pinned by `tests/characterization/auth-actions.test.ts`,
  and a forgotten caller then fails safe. `endAllSessions` is the only caller of
  `revokeAllAuthSessions` and always revokes (reason `logout_all`).
  Key creation is refused when the account's token version changed since the password
  check (`createApiKey` takes `expectedTokenVersion`, as `createAuthSession` does), so a
  key cannot be issued with a password that a reset or logout-all just invalidated.
- Integration tests for both paths and for "a plain password change leaves keys alive".
- Characterization tests of the auth entry points must pass unchanged.

### PR 4. Billing for key traffic **[owner]**

- Migration `0055_transaction_api_key.sql`: `Transaction.api_key_id` uuid null,
  references `ApiKey` on delete set null; a partial index
  `(api_key_id, created_at) WHERE api_key_id IS NOT NULL` (small, so building it does
  not hold the table for long).
- `API_USAGE_MARKUP = 1.5` in `lib/billing/constants.ts`. `chargeUsage` takes optional
  `apiKeyId` and `markup` (default `USAGE_MARKUP`); the chat's calls are untouched.
- `server/modules/billing/`: `TurnSlotKind` gains `api` with its own limit;
  `sumApiKeySpendSince` (sum of debits of keys since an instant, with `getApiKeySpendThisMonth` in `server/modules/api-keys/` as its caller for the endpoints; the month starts at 00:00 Moscow time
  on the 1st); the budget check of step 4 above with the in-flight holds (Redis, with an
  in-memory fallback as the turn slots have; not built so, see "Fail-closed holds" below and
  "What was built differently").
- `reserveApiBudget({ userId, apiKeyId, keySpendLimitMinor, wantedUsd, minimumUsd, ttlMs })`
  (`server/modules/billing/api-budget.ts`) is what PR 6 calls before forwarding a
  request. It prices both amounts at `API_USAGE_MARKUP`, reads the key's spend since the
  start of the Moscow month, and atomically holds `min(wanted, free)` against both the
  account balance and the key's remaining limit (`api-budget-holds.ts`; the holds of
  requests still running count). After the hold it reads the balance and the key's spend
  again and keeps the hold only if the balance did not drop and the spend did not rise
  (a request charged and released in between is otherwise counted nowhere); otherwise it
  releases and retries, up to 3 attempts. It returns `reserved` with `{ budgetUsd,
  heldMinor, currencyCode, release }`, where `budgetUsd` is the most provider cost the
  request may run up (the held amount converted back, rounded down), or `no_balance`,
  `pricing_unavailable` (no FX rate: the API refuses, unlike the chat),
  `insufficient_balance`, `key_limit_reached`, `contended` or `unavailable`. The caller
  must `release()` after the charge is written (idempotent, never rejects; the hold also
  expires with its `ttlMs`) and take an `api` turn slot (`acquireTurnSlot({ kind:
  "api" })`, 8 per account) as well.
- **Fail-closed holds.** When Redis is configured and the hold store fails for any
  reason, `reserveApiBudget` answers `unavailable` and holds nothing; there is no
  in-memory fallback (it would be per server instance, so N instances could each let a
  request spend the whole balance). A Redis outage therefore makes the public API refuse
  while the chat keeps working. This departs from this plan's earlier wording ("an
  in-memory fallback as the turn slots have"). The in-memory backend is used only when
  no Redis client is configured (local development and tests). The Lua script runs for
  real in the `integration` CI job, which has a `redis:7` service (`TEST_REDIS_URL`);
  locally that test is skipped.
- The migration sets `lock_timeout = '5s'` for its transaction: a deploy that cannot get
  the lock on `Transaction` fails and is retried instead of stalling every chat charge.
- `spentThisMonth` of PR 2 now reads real numbers.
- Unit and integration tests; `pnpm check:characterization-diff` must stay clean (the
  pinned behaviour of `chargeUsage` does not change).

### PR 5. Public API, read side: `/models`, key authentication, prices

- `lib/ai/gateway-model-ids.ts`: the short id -> gateway id map for text models, which
  today exists only as literals inside `customProvider` in `lib/ai/providers.ts`;
  `providers.ts` reads from it (mechanical, guarded by `model-registry.test.ts`, which
  gains a check that every visible text model has an entry).
- `server/integrations/ai-gateway/`: catalog fetch with a zod schema, cached for an hour
  (Redis, in-memory fallback), the last good copy kept when a refresh fails.
- `server/modules/public-api/`: `authenticate-key.ts`, `resolve-model.ts`,
  `model-pricing.ts`, `errors.ts` (`{ error: { message, type, code, param } }`, Russian and
  English text), `handle-models.ts`.
- `app/api/public/v1/models/route.ts`; limiters per key, per account and per IP for bad
  keys. No CORS headers. Neither the key nor `Authorization` is ever logged.
- `next.config.ts`: `rewrites()` with `beforeFiles` for host `api.gipiti.ru`
  (`/v1/:path*` -> `/api/public/v1/:path*`, `/cursor/v1/:path*` likewise) and a redirect
  of every other path on that host to `https://gipiti.ru`. Inert until the DNS exists.
  `proxy.ts` needs no change: `/v1/*` falls through it untouched.
- `GET /api/v1/api-models` (session auth): ids, names, providers and prices per 1M
  tokens in the account's currency with the 1.5 markup, for the price page.

### PR 6. Public API, paid side: `/chat/completions`, `/responses`, Cursor path **[owner]**

- `server/integrations/ai-gateway/gateway-http.ts` (raw `fetch`, abort signals,
  timeouts), `server/modules/public-api/`: `estimate-cost.ts`, `stream-usage.ts` (reads
  usage and the generation id out of the SSE stream without changing a byte),
  `charge-api-usage.ts` (cost source per the spike; a failed charge is logged with the
  key id and the generation id and never breaks the answer), `handle-chat-completions.ts`,
  `handle-responses.ts`.
- Route files with `maxDuration = 800`; `after()` passed in from the route.
- Image and video model ids answer a clear 400; request body size is capped.
- Integration tests against a local fake of the gateway (as the upload tests do for the
  Blob store): charge written with the key id and markup 1.5, hold released, 402 on an
  empty balance and on a spent key limit, charge after a client abort, no charge and a
  released hold on an upstream 5xx.
- `budgetUsd` guarantees "charge <= hold" only at the FX rate of the hold: `chargeUsage`
  reads the rate again, so an hourly FX refresh in between, like a chat turn spending the
  same balance without a hold, can end in the floor at zero (accepted in the risk table).
- `reserveApiBudget` results: `contended` -> 429 with a short retry, `unavailable` -> 503.
- Built on PR 4; opened once PR 4 is merged.

**As built (PR 6).** Departures and decisions the plan did not fix:

- **Modules.** One handler for the three routes, `handle-generation.ts`, parameterised by
  `{ upstreamPath, allowedShapes }` (`generation-routes.ts`), instead of
  `handle-chat-completions.ts` and `handle-responses.ts`. The front part of
  `handle-models.ts` (key, limiters, last-used touch) moved to `authenticate-request.ts`
  and both handlers call it. `GET /cursor/v1/models` is a fourth route over the models
  handler. `chargeUsage` gained one optional `reference` (`{ type, id }`), written to
  `Transaction.reference_type`/`reference_id`; API charges carry
  `gateway_generation` and the generation id.
- **Gateway credential**, per request, in this order: `AI_GATEWAY_PUBLIC_API_KEY` (new,
  optional, a key reserved for this traffic), `AI_GATEWAY_API_KEY`, the Vercel OIDC token
  (`VERCEL_OIDC_TOKEN`, else the `x-vercel-oidc-token` header of the request context),
  sent with `ai-gateway-auth-method` as `@ai-sdk/gateway` does. `@vercel/functions/oidc`
  is not imported: its entry pulls an optional AWS peer that Turbopack cannot resolve
  (the build failed), so the two reads are repeated in `gateway-credential.ts`. No
  credential is a 503 `service_unavailable`.
- **Estimate.** Input tokens = ceil(UTF-8 bytes of the body / 3) + 3 000 per image part
  (`TOKENS_PER_IMAGE`); an over-estimate on purpose. The walk is structural: only a part
  typed `image_url` / `input_image` whose URL is an inline `data:image/` or a remote
  `http(s)` image is flat-priced (its URL is left out of the byte count); every other
  string, including any other `data:` URL (`file_data`, `input_audio.data`, text that
  starts with `data:,`), counts by its full length. Output cap = the lowest of
  `max_completion_tokens`, `max_tokens` and `max_output_tokens` the client gave (all three
  validated on every route and shape), else 16 384; `n` (1..8 on the chat shape, only 1 on Responses, whichever route) multiplies the output side.
  A reasoning budget the client asked for (`reasoning.max_tokens`, `thinking.budget_tokens`,
  `thinking.budgetTokens`) is lowered to at most the cap and added to the output tokens
  priced. Wanted = input x highest input price + (cap + budget) x n x highest output
  price. Reasoning asked by effort only (`reasoning_effort` or `reasoning.effort` other than
  `none`/`minimal`, `reasoning.enabled: true`, or a `thinking` object of type `enabled` /
  `adaptive` without a budget) adds `EFFORT_ONLY_REASONING_TOKENS` (32 000) per completion
  unless the gateway id starts with `openai/` or `google/`
  (`PROVIDERS_COUNTING_REASONING_INSIDE_CAP`): measured on the real gateway, `anthropic`
  models put thinking on top of the cap (`max_tokens: 300` gave 927 completion tokens, 590
  of them reasoning), `google` keeps it inside (292 of 300), OpenAI counts it inside; the
  gateway's real effort-to-budget mapping is not documented. That amount is not lowered with
  the cap: it must fit the balance and the key limit, else the request is refused (402).
  Minimum uses 256 tokens. After the reservation the cap sent upstream is the lower
  of the requested and what the held budget pays for; below 256 the answer is 402. Every
  cap field the client set is lowered, a reasoning budget is lowered to the cap, and the
  shape's own field (`max_tokens` for chat, `max_output_tokens`) is added when the client
  gave none of its shape's.
- **Refused inputs (400 `invalid_request`, `param` names the field, bilingual message).**
  File parts: any content part of type `file` or `input_file` in `messages`/`input`
  (`param` is the part's path); providers bill files per page, not by bytes, so bytes / 3
  would under-price them. `input_audio` stays allowed and byte-counted. Inputs the gateway
  would fetch or bill outside the request's bytes: any string
  `file_id` or `file_url` (a file part, `input_file`, `input_image`), and on Responses
  `previous_response_id`, `conversation` and `prompt`; the client must send the content
  inline. Hosted tools: any tool whose `type` is not `function` (a tool with no `type` is
  allowed when it has a `function` key), so `web_search`, `web_search_preview`,
  `code_interpreter`, `image_generation`, `file_search`, `computer_use`, `mcp`, `custom`
  are refused with `param: "tools"`, and so is a top-level `web_search_options`. A
  doubt: the exact flat tool `type` Cursor sends is still unknown (the spike used
  `function`); a Cursor tool with another `type` is refused until it is seen.
- **Stripped from requests** (source: the gateway's OpenAI Chat Completions configuration
  page, `/docs/ai-gateway/sdks-and-apis/openai-chat-completions/advanced`): the top-level
  `models` (fallbacks) and `provider` (`sort` shorthand), `providerOptions` whole (the
  gateway's routing options and the model providers' own switches for priced extras: a
  thinking budget, hosted search, a priority tier, none of which the estimate sees), and
  `service_tier`. Responses are sent with `store: false`. `background: true` is a 400. The
  `ai-reporting-user` header is not sent.
- **Upstream statuses.** 400, 404, 413, 422 pass through (sanitised; a non-JSON body is
  replaced by the API's own error); 429 becomes 503 with `Retry-After: 5`; 401, 402, 403,
  other 4xx and every 5xx become 502 `upstream_error` and are logged without the body.
  None of them charges. A network failure is 502 (see Settlement for who is charged).
- **Settlement.** The gateway's `x-generation-id` header is read before any body byte and
  seeds the settlement, so a lookup is possible whatever the body delivers. A non-streamed
  request waits 700 s for the headers (`GATEWAY_HEADERS_TIMEOUT_MS`, under the route's 800
  s). If they never come the gateway may be generating: 502 `upstream_error`, and the
  reserved budget is charged as cost unknown (`charged the estimate`, `reason: timeout`;
  there is no id to look up). A failure that provably came before the request was sent
  (`NOT_SENT_ERROR_CODES` in `gateway-http.ts`: ENOTFOUND, EAI_AGAIN, ECONNREFUSED,
  EHOSTUNREACH, ENETUNREACH, ENETDOWN, EADDRNOTAVAIL, UND_ERR_CONNECT_TIMEOUT and the TLS
  certificate errors, read from `cause` and `AggregateError.errors`) is 502 and no
  charge; any other failure after the send is 502, no charge, logged as `upstream failed
  after send, not charged`. A relayed stream ends 700 s after the forward (`stream-limits.ts`;
  there is no idle timeout, a reasoning model may be silent for minutes): the upstream is cancelled, the client's stream closed
  (no `[DONE]`), the timer that fired is logged (`stream stopped`) and the request is
  settled as below; a non-streamed 2xx body that is still unread at the same mark is
  cancelled, answered 502 and settled as cost unknown (lookup by the header's id, else the
  budget); an event over 24 MB does the same and its bytes are dropped, never
  forwarded. A cost is `gatewayCost` when positive, else a positive `cost`; a final 0 for a
  priced model charges nothing and logs `zero cost for a priced model`. A generation id
  over 128 characters is charged without the reference. A unique index (migration `0056`,
  `reference_type = 'gateway_generation'`) allows one charge per generation: a unique
  violation of that index is "already charged" (another unique violation is an ordinary
  failure); any other charge error is retried once after 500 ms, but only when the charge
  carries a reference (the index then stops a second debit); budget charges, no id and an
  id over 128 characters are not retried. A real cost above the held amount logs
  `cost above the hold` (`heldMinor`, `costMinor`). Migration `0057` adds
  `transaction_user_api_created_idx` on `(user_id, created_at)` for API rows, for the usage
  table's API filter, which PR 8 reads (the planner assertions are in
  `server/modules/billing/__integration__/list-transactions.integration.test.ts`).
  A known cost is charged before a non-streamed answer is sent; a missing
  one is looked up (8 s, then every 4 s, until 40 s) and finally replaced by the reserved
  budget, logged as `charged the estimate`, with the settlement started at once and handed
  to `runAfterResponse`. A stream is pumped to its end whether or not the client is
  there, and its settlement is handed to `runAfterResponse` when the response is returned.
  The budget hold is released after the charge attempt, then the slot, once.
- **BYOK.** The gateway team has its own Anthropic key. For a BYOK generation the gateway
  reports `cost` and `gatewayCost` as 0 (nothing is debited from the gateway balance; the
  provider bills the owner directly) and carries the real amount in `marketCost` (+
  `surchargeCost`), `usage.market_cost` and `cost_details.upstream_inference_cost`; the
  lookup has `total_cost` and `gateway_cost` 0 and `market_cost` and
  `upstream_inference_cost` set. What a generation costs the owner is what the gateway
  debits plus what the provider bills, so the highest of the amounts present is billed
  (`extract-cost.ts` for answers, `readLookupCost` in `gateway-http.ts` for the lookup); for
  an ordinary generation they are all equal, so nothing changes there. The chat has a
  narrower rule (GIPITI-267, `stepGatewayCostUsd` in `app/(chat)/api/chat/_lib/usage.ts`): the
  first positive of `cost`, then `marketCost`, no maximum; the two agree only while BYOK
  reports `cost` as exactly 0. `zero cost for a priced model` is now logged only
  when every field is present and zero. The market figure already carries cache discounts
  (measured on a prompt-cache hit, see the spike addendum), so billing the highest does not
  overcharge a cached request.
- **Sanitised answers.** `provider_metadata.gateway` and the cost fields of `usage` (also
  `surcharge_cost` and `reporting_tag_write_cost`) are removed; an event without them is
  forwarded byte for byte.

### PR 7. Web: keys page and the entry card

- `app/api-keys/page.tsx` (list A, empty state, "not available" state with the two
  conditions, phone layout), dialogs for create (variant B), "key created" (copy, shown
  once), details, revoke; `_lib/load-api-keys-page-data.ts`; hooks over
  `api.me.apiKeys.*` with one SWR key in `client/shared/api/swr-keys.ts`.
- "API" card on `/subscription` (`app/subscription/page.tsx`, before
  `TransactionHistoryCard`), shown only when the flag is on.
- `/api-keys` added to `PROTECTED_ROUTE_PATTERNS` in `proxy.ts`; the page is
  `notFound()` when the flag is off.
- Strings in `messages/ru.json` (`apiKeys.*`), error texts through
  `client/shared/api/api-key-error-message.ts` (`getApiKeyFormError`, `getRetryAfterMessage`) and
  the `api.apiKey*` keys of `domain-error-keys.ts`. Styles from the account pages' CSS module; components
  under 200 lines.
- Playwright e2e: create a key, see it once, revoke it.

### PR 8. Web: instructions and prices page, API filter in the usage table

- `app/api-keys/docs/page.tsx`: connection steps (base URL, Cursor, generic OpenAI
  client), model ids and prices from `GET /api-models`, the error table.
- `GET /me/billing/transactions` gains an optional `source` (`chat` | `api`) and the DTO
  an `apiKeyName` (both additive); `list-transactions-page.ts` filters and joins;
  `components/token-history-table.tsx` gets the "Все / Чаты / API" control (visible when
  the flag is on) and `getTransactionPageKey` a slot for it; the pager's cursor stack
  resets when the filter changes. The row title falls back to "API · <key name>".
- Needs PR 4 and PR 5.

### PR 9. Docs

`CLAUDE.md` (the public API, the module layout, the flag, the "Live so far" line), the
plan's implementation notes and `status: done`, `requirements.md` where the build
departed from it, `.env.example` if a variable was added. The files of
`docs/plans/api-keys/` are committed with PR 1.

### What the owner sees when he returns

PRs 1, 2, 5, 7 merged (if green and reviewed); PRs 3 and 4 open and waiting; PR 6 and
PR 8 prepared on top of PR 4 and opened as soon as it is merged. Then the owner's own
steps, which I will list again at the end:

1. Create the flag `isApiKeysEnabled` in Vercel and turn it on for testers, but for
   anyone only after PR 3 (keys revoked on password reset and "log out everywhere") and
   PR 6 are merged: the "new key" email tells the user that a password reset revokes all
   keys.
2. `api.gipiti.ru`: DNS, the domain in Vercel, a Firewall exception for the host (and
   for `/api/public/` until then).
3. Send the letter to Vercel (`docs/plans/api-keys/vercel-aup-letter.md`).
4. Try a key in Cursor and in Dictator on production with the tester flag.
5. The offer text, before opening to everyone.

## Not in this plan

- `POST /messages` (Claude Code), speech recognition, image and video generation,
  embeddings.
- Pausing a key after a series of failed requests (the requirements list it; the
  limiters cover the first version) and the GitHub secret scanning registration. Both
  are the second stage.
- IP allow lists and per-model restrictions of a key.
- A public developer page on the marketing site.

## Risks

| Risk | Handling |
|---|---|
| Vercel's AUP may forbid this use of the gateway | flag off for everyone but testers until Vercel answers in writing |
| No trustworthy cost for raw HTTP | the spike runs first; three sources in order of preference; stop and ask if none works |
| A request costing more than the balance | worst-case estimate, `max_tokens` lowered to the budget, in-flight holds; `chargeUsage` still floors at zero, so what is left of the risk is the error of the input estimate |
| Bonus farming through the API (decision 2 allows bonuses) | verified email, disposable domains refused at sign-up, limiters, holds; watched during the tester phase |
| Charge lost when the client disconnects | upstream read to its end in `after()`; integration test |
| The catalog has no price for a model | that model is not listed in `/models` and is refused, never served unpriced |
| `providers.ts` refactor breaks the chat | mechanical change, registry test, `review` agent, local chat turn before the PR |
| Migration on `Transaction` in production | nullable column, partial index, in an **[owner]** PR |
| Leaked key | hash only, shown once, instant revoke, spend limit, email on creation, no access to the internal API |
| Long streams on Vercel | `maxDuration = 800` as the chat route; upstream timeouts on every call |

## Verification

- Every PR: `pnpm check`; `pnpm test:integration` when the database is touched;
  `pnpm api:spec` when a contract changes; `pnpm check:characterization-diff`.
- Every PR with logic: the `review` agent on Opus before the merge, findings fixed in
  the same PR.
- Local end to end (dev server, `mcp-tester`, the flag turned on with the
  `vercel-flag-overrides` cookie): create a key in the browser pane and compare the
  screens with the mockups; `curl` `GET /api/public/v1/models`, a streamed and a plain
  `chat/completions`, a `responses` call; check the `Transaction` row (key id, markup
  1.5, amount) and the balance; revoke the key and see 401; set a 1 RUB key limit and
  see 402; an internal `/api/v1/me` call with the API key answers 401.
- After each merge: production deployment and runtime errors through the Vercel MCP
  tools; with the flag off, `GET https://gipiti.ru/api/public/v1/models` with a made-up
  key answers 401 in the OpenAI error format.
- Live clients (Cursor, Dictator): the owner, with the tester flag, once the host is up.

## As built (PR 8)

- `/api-keys/docs` carries the instructions and the price table; at 720 px and below the keys
  card head stacks.
- `GET /me/billing/transactions` takes an optional `source=chat|api` (`totalCount` follows the
  filter) and every row carries `apiKeyName` (the key's current name; null for a chat row or a
  deleted key). Both are additive. `chat` means spends made in the app (`type = 'usage_debit'`
  and no key); top-ups, bonuses, refunds and pool resets appear only unfiltered. The per-user
  partial index for `api` (`transaction_user_api_created_idx`) comes with migration 0057 (PR 6).
- The usage page shows an "All / Chats / API" radio group only when `isApiKeysEnabled` is on;
  with it off nothing changes and no `source` is sent. The SWR key has a source slot, the cursor
  stack resets to the first page on a filter change, a key-made row reads "API · <name>".

## Implementation notes: PR 9

- Documentation and two tests; no production behaviour changes. `CLAUDE.md` gained the
  section "Public API (API keys)" (routes, host and rewrites, flag, key, one request step by
  step with the file of each step, charging, failures, BYOK, reasoning, limits, errors, logs,
  tests), the management endpoints and the `source` / `apiKeyName` additions under "API v1",
  the markup, `Transaction.api_key_id` and the monthly spend under "Billing", the revocation
  of keys under "Authentication", the keys screens under "Web API client", the gateway
  catalog under "AI integration", the two variables under "Environment Variables", and gotchas
  14 to 20.
- `app/api-keys/docs/_lib/__tests__/docs-lib.test.ts` now checks the docs page's error table
  against `PUBLIC_API_ERRORS` both ways: every row names an existing code with its HTTP status,
  and every code has a row or sits in the test's explicit list of exclusions (empty). Two
  rows were missing and are added (`not_found` 404, `internal_error` 500, texts under
  `apiKeys.docs.errors.rows` in `messages/ru.json`).
- `list-transactions.integration.test.ts` asserts that the page query and the count query of
  `source: "api"` can use `transaction_user_api_created_idx` and do, with no sequential scan.
  The assertion does not depend on statistics: `explainWithOnlyIndex` runs `EXPLAIN` of the
  service's own query on one reserved connection inside a transaction that is always rolled
  back, with sequential and bitmap scans off and every other index of `Transaction` (except
  constraint keys) dropped, so the plan names the index only if the query implies its
  predicate (`api_key_id IS NOT NULL`). Nothing is committed. Checked to fail: with the
  `api` condition removed from the query the plan is a `Seq Scan` and both tests fail. The two
  older planner tests of the file (the unfiltered page and count) use the same helper.

## What was built differently from the plan

- The spike found the cost in the answer itself, so the cost source order is the answer, the
  generation lookup, the reserved budget, and the budget is charged only as a last resort.
- The gateway's cost and routing metadata are removed from answers, so they are not piped back
  unchanged; `stream_options.include_usage` is not forced; the `ai-reporting-user` header is
  not sent.
- Holds are fail-closed, with no in-memory fallback when Redis is configured (the plan said the
  turn slots' fallback).
- One handler (`handle-generation.ts`) for the three paid routes instead of
  `handle-chat-completions.ts` and `handle-responses.ts`; `GET /cursor/v1/models` is a fourth
  route; the front part of `handle-models.ts` is `authenticate-request.ts`.
- Migrations are `0054` (key), `0055` (`api_key_id`), `0056` (one charge per generation) and
  `0057` (the usage filter's index), not `0052` / `0053` as first numbered.
- `AI_GATEWAY_PUBLIC_API_KEY` (a dedicated gateway key) and the OIDC token are credential
  sources; `@vercel/functions/oidc` is not imported (Turbopack cannot resolve its optional AWS
  peer), the two reads are repeated in `gateway-credential.ts`.
- Refused inputs the plan did not list: file parts, `file_id` / `file_url`, non-image
  `data:` URLs, `previous_response_id`, `conversation`, `prompt`, hosted tools, `background`.
  Stripped from requests: `models`, `provider`, `providerOptions`, `service_tier`.
- Reasoning tokens: an effort-only reserve of 32 000 tokens for providers that count thinking
  on top of the cap; the estimate prices the highest tier, doubled when the price varies by
  provider.
- BYOK generations are billed at the highest of the amounts present (market cost included).
  The chat's rule since GIPITI-267 is narrower: the first positive of `cost`, then
  `marketCost`.
- Names: the plan's `getApiKeySpendSince` is `sumApiKeySpendSince` (the query) and
  `getApiKeySpendThisMonth` (its caller in `server/modules/api-keys/`).
- `chargeUsage` gained `reference`; a unique partial index allows one charge per generation,
  and a charge is retried only when a second debit is impossible.
- Upstream 429 is 503 with `Retry-After: 5`; 401, 402, 403, other 4xx and 5xx are 502.
- One deadline (700 s from the forward) and no idle timeout; the request log is one line
  per request.
- A key's `spentThisMonth` is `null` for an owner without a balance row; the "API" card shows
  the month's spend of all keys, not seven days.
- Not built (second stage, as the plan said): `POST /messages`, pausing a key after a series of
  bad requests, GitHub secret scanning registration, a public developer page. Live clients
  (Cursor, Dictator) are not yet tried with a real key.
