---
date: 2026-12-13
status: accepted
branch: feat/prompt-cache-observability
session: 33c8fe84-f3ee-49bd-a955-0aede10d6404
---

# Prompt caching: measure it, turn it on for the public API, tighten it in the chat

## Context

The owner suspects the models do not use the prompt cache fully and that this
makes requests much more expensive. I checked the code, the provider docs and
30 days of production data from the AI Gateway (2026-11-13 to 2026-12-13).

**What the data says** (share of prompt tokens; "read" is billed at 5-10% of
the input price, "write" at 125%, "uncached" at 100%):

| Traffic | Requests | Uncached | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| Chat, OpenAI (mostly `gpt-6-luna`) | 1 733 | 0.2% | 74.5% | 25.2% |
| Chat, Google text models | ~120 | 15-45% | 54-85% | n/a (implicit) |
| Chat, Anthropic | 31 | 0% | 51.7% | 48.3% |
| **Public API (API keys), Anthropic** | **38** | **100%** | **0%** | **0%** |
| Public API, OpenAI / Google / Moonshot / xAI | 31 | 1-30% | 64-74% | 0-29% |

Conclusions:

1. **Caching is not off in the chat.** `getProviderOptions` (`lib/ai/models.ts`)
   has sent `gateway: { caching: "auto" }` since June. OpenAI, Google, xAI,
   DeepSeek and Moonshot cache by themselves (implicit) and hit 60-85%.
2. **The real hole is the public API.** `prepareUpstreamBody`
   (`server/modules/public-api/prepare-upstream-body.ts`) removes the client's
   `providerOptions` whole and adds nothing back, so a request to an
   explicit-caching provider (Anthropic) carries no cache marker. All 882 000
   Anthropic input tokens of API-key traffic were billed at full price: a
   36 000-token Opus 5.5 request costs the user about 20 RUB of input instead
   of about 2-3 RUB. Agent clients (Cursor, Cline) resend the whole context on
   every step, so this is exactly the traffic where the cache matters most.
3. **Anthropic in the chat caches, but writes too much** (48% of tokens are
   writes, against 25% for OpenAI). Causes: the gateway's automatic markers use
   the 5-minute lifetime while people answer slower than that (OpenAI keeps
   30 minutes); every new chat writes the shared tools + system prefix again
   (7 500 tokens on Opus 5.5, 11 400 on Sonnet 5.5); reasoning parts are
   stripped from history, so the tool results of a turn are written a second
   time on the next turn. The sample is small (31 requests).
4. **This becomes real money now**: the default model is switching to
   Sonnet 5.5 (branch `feat/default-model-sonnet-5-5`), 20x the input price of
   `gpt-6-luna`. Moving the current `gpt-6-luna` volume (44.7M prompt tokens a
   month) to Sonnet 5.5 costs roughly $89/month with no cache, $56 at today's
   Anthropic read/write ratio and $29 at the ratio OpenAI gets. Users pay x2.
5. **Nobody can see any of this in the app.** Cache token counts are not
   logged or stored; only the dollar cost is.

For scale: text models are about a quarter of the gateway bill today ($90 a
month in total, $56 of it image and video models, which have no prompt cache).
The plan is about not letting the Sonnet 5.5 default and API traffic multiply
that, not about a large saving on today's bill.

## How the cache works (research summary)

All providers match a **prefix**, rendered as tools, then system, then
messages. One changed byte invalidates everything after it.

| Provider | Mode | Minimum | Lifetime | Write | Read | Hit shown in |
| --- | --- | --- | --- | --- | --- | --- |
| Anthropic | explicit `cache_control` markers, 4 at most | 512 tokens (5.5 family) | 5 min, or 1 h with `ttl: "1h"` | 1.25x (5 min), 2x (1 h) | 0.1x (0.05x on Sonnet / Opus 5.5) | `cache_read_input_tokens`, `cache_creation_input_tokens` |
| OpenAI GPT-5.6+ | implicit | 1 024 | 30 min (12 h, Responses only, 2.5x) | 1.25x | 0.1x (0.05x on some) | `cached_tokens`, `cache_write_tokens` |
| Google Gemini | implicit | 4 096 (6 144 on 3.7/3.8 Flash) | up to 24 h | free (1.25x on Gemini 4 Hydrogen+ from 2027-01-12) | 0.05-0.1x | `cachedContentTokenCount` |
| DeepSeek, xAI, Moonshot | implicit | provider-specific | minutes to 1 h | free | discounted | `cached_tokens` |

AI Gateway on top of that:

- `providerOptions.gateway.caching: "auto"` adds Anthropic markers at two
  places: the last message and the message before the last user message (the
  system message when there is none). Always the 5-minute lifetime. Implicit
  providers need nothing.
- A 1-hour lifetime needs our own markers (`cacheControl: { type: "ephemeral",
  ttl: "1h" }` on a message), or, on the Responses API only, top-level
  `caching: "auto"` with `cache_ttl: "1h"`.
- **Session affinity**: caches live per provider, so the gateway pins a
  conversation to the provider that served it. The session id is
  `providerOptions.gateway.sessionId`, else an `x-session-id` header, else
  `prompt_cache_key`, else a fingerprint of the first messages and tools. We
  send none, so every session is a fingerprint, and pinning is skipped for
  short prompts (`skipped_below_min_prefix` in the metrics).

## Rules we adopt

1. Nothing volatile before the conversation: no dates, ids or per-request text
   in the system prompt or tool descriptions; tools in one fixed order.
2. History is append-only. A change to an old message is a full rewrite.
3. The tool set does not change inside a chat (it is first in the prefix).
4. Thinking / effort settings stay the same inside a chat where possible; a
   change is a known, accepted miss.
5. One explicit session id per conversation.
6. Every change is judged by measured read / write / uncached tokens, per
   model, not by "caching is enabled".

A unit test pins rules 1-3 for the chat (Stage 1).

## How to check a cache hit

- **One request**: the usage of the answer. AI SDK: `usage.inputTokenDetails`
  (`cacheReadTokens`, `cacheWriteTokens`, `noCacheTokens`). Raw HTTP:
  `usage.prompt_tokens_details.cached_tokens` (chat) or
  `usage.input_tokens_details.cached_tokens` (Responses). A second identical
  request within the lifetime must show read > 0.
- **One turn in the app**: the new `[chat-cache]` and `[public-api] request`
  log fields (Stages 1 and 2).
- **Production, by model**: gateway metrics, no code needed:

  ```bash
  vercel --scope riabkov-team metrics --all --since 30d --json --data '{"metrics":{"requests":{"metric":"vercel.ai_gateway.request.count","aggregation":"count"},"input":{"metric":"vercel.ai_gateway.request.input_tokens","aggregation":"sum"},"cached":{"metric":"vercel.ai_gateway.request.cached_input_tokens","aggregation":"sum"},"cacheWrite":{"metric":"vercel.ai_gateway.request.cache_creation_input_tokens","aggregation":"sum"}},"groupBy":["aiModel","deploymentId"],"rowLimit":5000,"filter":"authMethod eq '"'"'oidc'"'"' and environment eq '"'"'production'"'"'"}'
  ```

  A row with an empty `deploymentId` is public API traffic (raw HTTP), a row
  with one is the chat. Hit rate = cached / (input + cached + cacheWrite).
  Other useful dimensions: `affinityOutcome`, `clientSessionIdSource`,
  `generationId`.

## Work, in order

Each stage is its own PR. Stages 1 and 2 do not depend on each other.

### Stage 0. Two spikes and one query (no production change)

**Status (2026-12-13):** spikes 1 and 2 are done, results in the "Prompt
caching addendum" of `docs/plans/api-keys/spike-findings.md` (in the Stage 2
PR). In short: `providerOptions.gateway.caching: "auto"` in the body works on
all three public routes, streamed or not (second request: 10 430 of 10 434
tokens read, 10x cheaper); top-level `caching` works only on Responses; the
one-hour marker works through the AI SDK and coexists with `caching: "auto"`;
`toolChoice: "none"` keeps the cache on Anthropic and OpenAI and not on
Gemini. Query 3 is not run yet.

Results go to `docs/plans/api-keys/spike-findings.md` as a "Prompt caching"
addendum. Cost: cents, on `anthropic/claude-haiku-5.5` with a 3 000-token
prompt, sent twice.

1. **Raw gateway HTTP** (what the public API forwards). For
   `/v1/chat/completions`, `/v1/responses` and `/cursor/v1/chat/completions`,
   streamed and not: does body `providerOptions: { gateway: { caching: "auto" } }`
   produce a write, then a read? Exact usage field names for read and write in
   each shape. Does top-level `caching` / `cache_ttl` work on Responses? Is the
   real cost in the answer correct when part of the input is a cache write
   (it must be, the charge depends on it)?
2. **AI SDK through the gateway** (the chat): does a 1-hour marker on the
   system message survive (`providerOptions.anthropic.cacheControl` with
   `ttl: "1h"`), together with `caching: "auto"` and without it? How is it
   attached to `instructions` in `ai` 7 (a system message object or a string)?
   Does `toolChoice: "none"` keep the tools block (and the cache) on Anthropic,
   OpenAI and Gemini, or does the SDK drop the tools?
3. **Pauses between turns** (read-only SQL on production, run by the owner or
   with his approval): for user messages of the last 30 days, the share of
   follow-up turns that come under 5 min, 5-60 min, over 1 h after the previous
   one (`lag("createdAt") OVER (PARTITION BY "chatId" ...)` on `Message_v2`
   where `role = 'user'`). This decides Stage 3c.

### Stage 1. See the cache (chat)

**Status (2026-12-13):** done in this PR. Departures from the list below: the
tool list moved to `chat-tools.ts` and the message assembly to
`model-messages.ts` (pure moves, so the prefix test runs the real builders);
the token sums reach `chargeUsage` as an optional `tokenUsage` and `charge.ts`
needed no change; the log also carries `isResend` and `pinnedProvider`; a
failing cache summary never skips the charge. Only turns that finish normally
get the log line and the metadata (stopped and failed turns do not).

- `app/(chat)/api/chat/_lib/usage.ts`: a pure `summarizeCacheUsage(steps)`
  that sums over **all steps** of a turn (every step is one billed request):
  `inputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `noCacheTokens`. Map
  `cacheWriteTokens` in `withLegacyTokenFields` next to the existing
  `cacheReadTokens` mapping.
- `app/(chat)/api/chat/_lib/handlers/text-chat.ts`: one structured line per
  turn, `[chat-cache]`, next to the existing `turn charged` log: `chatId`,
  `userId`, `modelId`, `steps`, the four token sums, `finalProvider` and the
  affinity outcome from `providerMetadata.gateway.routing`,
  `secondsSincePreviousTurn`, the thinking setting, `isFinalStepForced`. Ids
  and numbers only, never text.
- `server/modules/billing/balance.ts` (`TransactionMetadata`) and
  `app/(chat)/api/chat/_lib/charge.ts`: store the four token sums in the
  `usage_debit` row's metadata, so the hit rate can be read per user and per
  model after the Vercel logs are gone (and later shown in the admin
  dashboard). The amount charged does not change. `tests/characterization/
  chat-post.test.ts` does not pin metadata today; if the diff guard objects,
  the PR says so and carries `characterization-change`.
- New `app/(chat)/api/chat/_lib/__tests__/prompt-prefix.test.ts`: builds the
  request of turn N and of turn N+1 for the same chat with the real builders
  (`systemPrompt`, `buildContextMessage`, the tool list, `sanitizeHistory`)
  and asserts the serialized tools + system + messages of N is a byte prefix
  of N+1. This is the guard for the rules above.
- `lib/ai/prompts.ts`: fix the comment on `buildContextMessage` (it says the
  message sits "below the auto-cache breakpoint"; it sits at index 0, inside
  the cached prefix, which is fine only while it is stable).
- `docs/ops/prompt-cache.md`: the three checks above, the metrics command, how
  to read the log line, the per-provider table.

### Stage 2. Public API: send the cache marker (the confirmed leak)

**Status (2026-12-13):** merged as #416.

- `server/modules/public-api/prepare-upstream-body.ts`: after the strip, set
  our own `providerOptions: { gateway: { caching: "auto" } }` (the client's
  `providerOptions` is still dropped whole). Add the client's top-level
  `caching`, `cache_ttl` and `cache_anchor_items` to `STRIPPED_FIELDS`: today
  they pass through untouched, and a client could ask for the 1-hour write
  price that the estimate does not see. For the Responses shape set what spike
  1 shows to work. Client `cache_control` blocks inside messages and
  `prompt_cache_key` keep passing, as now.
- No session id is added (changed after the spike): the gateway already
  takes a client's `prompt_cache_key` as the session id, fingerprints the
  conversation otherwise, and the spike showed the fingerprint pins the
  provider from the second request.
- A client's own `cache_control` marker keeps passing, but its `ttl` is
  removed (added after the spike): a one-hour write costs 2x the input price,
  which the hold does not cover. The same hole exists today.
- **The hold must cover the write premium.** `server/integrations/ai-gateway/
  parse-catalog.ts` parses the cache-write price; `server/modules/public-api/
  model-pricing.ts` takes `maxInputUsdPerToken` as the highest of the input
  tiers and the cache-write price (Sonnet 5.5: $2.50 instead of $2.00 per
  million). `estimateRequestCost` then needs no change. Bump the Redis key
  `ai-gateway:catalog:v5` to `v6` (the parsed shape changes). This also fixes
  today's under-estimate for OpenAI, which already bills writes at 1.25x.
- `server/modules/public-api/request-log.ts` plus a small pure
  `extract-token-usage.ts` beside `extract-cost.ts`: `inputTokens`,
  `cachedInputTokens`, `cacheWriteTokens` in the `[public-api] request` line
  (last chunk of a stream, plain answer, `response.completed`).
- `app/api-keys/docs/`: a short "Prompt cache" card (it is automatic; keep the
  beginning of the prompt stable; cached tokens are in `usage`). Strings in
  `messages/ru.json`.
- Tests: `prepare-upstream-body.test.ts` (marker added, client fields
  stripped), `parse-catalog` and `model-pricing` tests (write price raises the
  maximum), `handle-generation.test.ts` (log fields),
  `public-generation.integration.test.ts` with `fake-gateway.ts` (the
  forwarded body carries the marker; an answer with cached usage is charged
  its reported cost). Update `CLAUDE.md` ("One request", step 7).

### Stage 3. Chat: fewer writes on Anthropic

3a. **Session id** (`text-chat.ts`, where `providerOptions` is assembled):
`gateway: { caching: "auto", sessionId: chatId }`. One line; removes the
fingerprint edge cases and keeps a chat on the provider that holds its cache.

3b. **Final step keeps its tools** (`final-step.ts`): `activeTools: []`
removes the tools block, which is first in the prefix, so the largest request
of a tool-heavy turn is billed uncached. Replace with `toolChoice: "none"` for
`anthropic/` and `openai/` models, where spike 2 showed the cache is kept;
keep today's behaviour for the rest (Gemini drops the tools either way). The reminder message stays (it is appended).
`final-step.test.ts` updated. Do this only if Stage 1 shows forced final steps
are not rare.

3c. **1-hour lifetime for Anthropic models**, decided by numbers, not by
default. A 1-hour write costs 2x instead of 1.25x, so:
- for the shared tools + system prefix it pays off from about two cold starts
  an hour per model (count them in `[chat-cache]`: read = 0 and write close to
  the prefix size);
- for the conversation it pays off when roughly more than 10-15% of follow-up
  turns come 5-60 minutes after the previous one (query of Stage 0).
If yes: new pure `app/(chat)/api/chat/_lib/cache-breakpoints.ts`
(`applyAnthropicCacheBreakpoints`), used only for `anthropic/` gateway ids:
`caching: "auto"` is not sent for them, and our own markers go on the system
message and on the last message of each step (through the existing
`prepareStep` hook, composed with `prepareFinalStep`), all with `ttl: "1h"`
(a longer lifetime may not follow a shorter one, so the two modes are not
mixed). Other providers keep `caching: "auto"`. Unit tests for marker
placement and the 4-marker limit.

### Stage 4. Only if the logs show it

- Context message drift (`buildContextMessage`: city or project context
  changed mid-chat rewrites the whole chat). Fix by freezing the context at
  the chat's first turn.
- Reasoning parts stripped by `sanitizeHistory` make the next turn rewrite the
  previous turn's tool results. Replaying them is possible now that a chat is
  bound to one model, but touches signature handling for three providers; a
  separate plan.
- A failed attachment fetch inlines a placeholder for one turn
  (`lib/ai/text-attachments.ts`) and flips the prefix twice.

## Risks

- **Under-holding in the public API**: a cache write costs more than plain
  input. Covered by the pricing change in Stage 2; `cost above the hold` in the
  logs is the alarm. The charge itself is the cost the gateway reports, so it
  stays correct.
- **A first request gets 25% dearer** on Anthropic (write premium) and pays
  back from the second request with the same prefix. One-shot API calls with
  no follow-up lose a little; agent loops and chats win a lot.
- **1-hour lifetime can lose money at low traffic**; hence the thresholds in
  3c and the measurement before it.
- **Gateway behaviour may differ from its docs** on raw HTTP; nothing in
  Stage 2 or 3 ships before its spike.
- **Logs**: only ids, model names and numbers; no message text.

## Verification

- `pnpm check` on every PR; `pnpm test:integration` for Stage 2.
- Local, chat: two turns in one chat on `haiku-5.5`; the second `[chat-cache]`
  line has `cacheReadTokens > 0` and a small `noCacheTokens`.
- Local, public API: the same 3 000-token request twice with a test key
  through `/api/public/v1/chat/completions` on an Anthropic model; the second
  answer has `usage.prompt_tokens_details.cached_tokens > 0`, and the
  `Transaction` row of the second is cheaper than the first.
- Production, a week after each stage, with the metrics command above:
  public API Anthropic rows go from 0% read to above 50% on multi-request
  sessions; chat Anthropic write share falls from 48% toward OpenAI's 25%;
  no growth of `cost above the hold`.

## Out of scope

Image and video models (no prompt cache), the title model (its 445-token
prompt is below every minimum), cached-input prices in the public price list.

## Sources

- Vercel AI Gateway: automatic caching, session affinity, provider options
  (vercel.com/docs/ai-gateway)
- Anthropic: prompt caching (platform.claude.com/docs)
- OpenAI: prompt caching guide (developers.openai.com/api/docs/guides/prompt-caching)
- Google Vertex AI: context caching overview (docs.cloud.google.com)
