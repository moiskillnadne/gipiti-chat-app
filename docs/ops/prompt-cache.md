# Prompt cache: how to check it

Providers cache a **prefix** of the request: tools, then the system prompt, then the
messages. One changed byte invalidates everything after it. The plan is
`docs/plans/2026-12-13-prompt-caching-measure-it-turn-it-on-for-the-publi.md`.

## How to check a cache hit

There are three levels.

1. **One request.** Read the usage of the answer. AI SDK: `usage.inputTokenDetails`
   (`cacheReadTokens`, `cacheWriteTokens`, `noCacheTokens`). Raw HTTP:
   `usage.prompt_tokens_details.cached_tokens` (chat completions) or
   `usage.input_tokens_details.cached_tokens` (Responses). A second identical request
   within the cache lifetime must show read > 0.
2. **One turn in the app.** The `[chat-cache]` log line (below). For API-key traffic,
   the `[public-api] request` line has `inputTokens`, `cachedInputTokens` and
   `cacheWriteTokens`.
3. **Production, by model.** Gateway metrics, no code needed:

   ```bash
   vercel --scope riabkov-team metrics --all --since 30d --json --data '{"metrics":{"requests":{"metric":"vercel.ai_gateway.request.count","aggregation":"count"},"input":{"metric":"vercel.ai_gateway.request.input_tokens","aggregation":"sum"},"cached":{"metric":"vercel.ai_gateway.request.cached_input_tokens","aggregation":"sum"},"cacheWrite":{"metric":"vercel.ai_gateway.request.cache_creation_input_tokens","aggregation":"sum"}},"groupBy":["aiModel","deploymentId"],"rowLimit":5000,"filter":"authMethod eq '"'"'oidc'"'"' and environment eq '"'"'production'"'"'"}'
   ```

   A row with an empty `deploymentId` is public API traffic (raw HTTP). A row with one is
   the chat. Hit rate = cached / (input + cached + cacheWrite). Other useful
   dimensions: `affinityOutcome`, `clientSessionIdSource`, `generationId`.

## Reading a `[chat-cache]` line

One line per chat text turn that finished normally, written next to `------TOTAL USAGE`
(`app/(chat)/api/chat/_lib/handlers/text-chat.ts`). Ids, model names, booleans and
numbers only.

Fields: `chatId`, `userId`, `modelId`, `steps`, `inputTokens`, `cacheReadTokens`,
`cacheWriteTokens`, `noCacheTokens` (all summed over every step of the turn, because
each step is one billed request), `finalProvider`, `clientSessionIdSource`,
`isAffinityPinned` and `pinnedProvider` (from the last step's
`providerMetadata.gateway.routing`; `isAffinityPinned` is `null` on a conversation's
first request, because `affinity` is `{}` then and becomes
`{ pinned: true, pinnedProvider: "anthropic" }` later), `isResend` (a regenerate only),
`secondsSincePreviousTurn` (null on the chat's first turn), `thinking` (`effort:<value>` or `budget:<value>`, null when unset) and
`isFinalStepForced` (the turn used all `stepLimit` steps), and the per-step breakdown:
`stepInputTokens`, `stepCacheReadTokens`, `stepCacheWriteTokens` and `stepToolCalls`
(comma-joined strings, one number per step in step order, e.g. `"7540,9605"`; strings
because `console.info` cuts arrays after 100 items) and `toolNames` (distinct tool names
in order of first use, never inputs or outputs).

- `isResend: true` marks a regenerate only: the user message was stored before the
  request, and the previous answer has just been deleted. An edit deletes the message
  and everything after it and re-sends it as a new message, so the line has
  `isResend: false`. In both cases `secondsSincePreviousTurn` is measured from an older
  message and looks longer than the real pause.
- In a turn 2 or later, the FIRST step's read (the first number of
  `stepCacheReadTokens`) is how much of the stored chat was reused. A first-step write
  (`stepCacheWriteTokens`) much larger than the new user message means the previous
  turn's content was written again; this is seen after turns with tool calls.
- **Hit rate** = `cacheReadTokens / inputTokens`.
- A turn 2 or later with `cacheReadTokens = 0` and `secondsSincePreviousTurn` under 300
  means the prefix broke (or the gateway moved the chat to another provider: look at
  `finalProvider` and `isAffinityPinned`). Anthropic's default lifetime is 5 minutes, so
  a longer pause is a normal miss there.
- A high `cacheWriteTokens` share on every turn means the prefix is rewritten, not
  reused.

`app/(chat)/api/chat/_lib/__tests__/prompt-prefix.test.ts` guards the prefix: the
request of turn N must be a prefix of the request of turn N+1.

The last step of a turn that used all its steps may not call tools. For Anthropic and
OpenAI the request keeps the tool definitions and sends `toolChoice: "none"`, so that step
still reads the cache (probed through the gateway on 2026-12-22 and 2026-12-23). Gemini gets
no tools: `none` loses its cache too, and it may call a tool anyway, which fails the turn.
Other providers were not probed and get no tools as well. Without tools the last step can
show a low read (`app/(chat)/api/chat/_lib/final-step.ts`).

Anthropic's docs say a `tool_choice` change invalidates the messages cache. Measured through
the gateway, `none` does not (the last step read everything the step before it had read and
written), so do not "fix" it from the docs: probe first. The numbers are in
`docs/plans/2026-12-23-keep-the-prompt-cache-on-the-last-step-of-a-turn.md`.

## Per provider

| Provider | Mode | Minimum | Lifetime | Write | Read | Hit shown in |
| --- | --- | --- | --- | --- | --- | --- |
| Anthropic | explicit `cache_control` markers, 4 at most | 512 tokens (5.5 family) | 5 min, or 1 h with `ttl: "1h"` | 1.25x (5 min), 2x (1 h) | 0.1x (0.05x on Sonnet / Opus 5.5 and 5.6) | `cache_read_input_tokens`, `cache_creation_input_tokens` |
| OpenAI GPT-5.6+ | implicit | 1 024 | 30 min (12 h, Responses only, 2.5x) | 1.25x | 0.1x (0.05x on some) | `cached_tokens`, `cache_write_tokens` |
| Google Gemini | implicit | 4 096 (6 144 on 3.7/3.8 Flash) | up to 24 h | free (1.25x on Gemini 4 Hydrogen+ from 2027-01-12) | 0.05-0.1x | `cachedContentTokenCount` |
| DeepSeek, xAI, Moonshot | implicit | provider-specific | minutes to 1 h | free | discounted | `cached_tokens` |

The gateway's `caching: "auto"` adds Anthropic markers at the last message and at the
message before the last user message, always with the 5-minute lifetime. Caches live
per provider, so the gateway pins a conversation to the provider that served it.

## Stored copy

Each chat `usage_debit` row of a text turn keeps the same sums in `Transaction.metadata`
(`inputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `noCacheTokens`), so the hit rate
can be read after the logs are gone. Only turns that finished normally have them: stopped
and failed turns are charged without the fields (and without a `[chat-cache]` line), so
the SQL undercounts those. Rows from before this change, and image, video and API rows,
have no such fields either.

```sql
SELECT
  model_id,
  count(*) AS turns,
  sum((metadata->>'inputTokens')::bigint) AS input_tokens,
  sum((metadata->>'cacheReadTokens')::bigint) AS cache_read_tokens,
  sum((metadata->>'cacheWriteTokens')::bigint) AS cache_write_tokens,
  sum((metadata->>'noCacheTokens')::bigint) AS no_cache_tokens,
  round(
    sum((metadata->>'cacheReadTokens')::numeric)
      / nullif(sum((metadata->>'inputTokens')::numeric), 0),
    3
  ) AS hit_rate
FROM "Transaction"
WHERE type = 'usage_debit'
  AND metadata ? 'inputTokens'
  AND created_at > now() - interval '7 days'
GROUP BY model_id
ORDER BY input_tokens DESC;
```
