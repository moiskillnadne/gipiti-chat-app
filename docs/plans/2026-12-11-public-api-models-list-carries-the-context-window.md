---
status: done
branch: feat/public-api-models-context-window
---

# Public API: the models list carries the context window

## Goal

`GET /v1/models` of the public API answers only `id`, `object`, `created`, `owned_by`. A client that
sizes its conversation history from the model's context window cannot learn it from us. Dictator
(the iOS/macOS app, user agent `Dictator/5055 CFNetwork`) refused a long conversation on
2026-12-11 with its own "This conversation has grown too long" message: the request never reached
the API (Vercel request metrics show only small 200s), it probed `GET /props` (llama.cpp's way to
report `n_ctx`, our host answers it with a 307 to gipiti.ru) and our list gave it no size.

The gateway catalog already states `context_window` and `max_tokens` (output) per model; the parser
drops them. Pass them through.

## What changes

1. `server/integrations/ai-gateway/parse-catalog.ts`: `GatewayCatalogEntry` gets
   `contextWindowTokens: number | null` and `maxOutputTokens: number | null`, read from the
   catalog's `context_window` and `max_tokens` (a positive integer, else null; a bad value never
   drops the entry).
2. `server/integrations/ai-gateway/catalog.ts`: the stored shape in Redis carries both fields; the
   key moves from `ai-gateway:catalog:v3` to `v4`, so a copy written by the old code is not read
   as one that lacks the fields.
3. `server/modules/public-api/resolve-model.ts`: `PublicModel` carries both numbers.
4. `server/modules/public-api/handle-models.ts`: each model in the list gets, when known,
   `context_length` (the OpenRouter name), `context_window` (the gateway's name), both the same
   number, and `max_output_tokens`. A field whose value is unknown is left out, never `null`.
   Not `max_tokens`: some clients read it as the context size.
5. Tests: the parser, the stored-copy round trip, the list.
6. Docs: `CLAUDE.md` ("Answers": what `GET /models` lists; the Redis key), this plan.

The change only adds fields; no client breaks.

## Risks

- We do not know which field Dictator reads. `context_length` and `context_window` cover OpenRouter,
  LiteLLM and the gateway's own shape; if Dictator still refuses, the next step is asking its
  author or answering `/props`.
- The body cap (4 MiB, `MAX_REQUEST_BODY_BYTES`) is below what a 1M-token window can hold. A client
  that fills the window gets 413 `request_too_large` from us (or Vercel's own 413 above 4.5 MB),
  not a silent failure. Accepted in review: the list states the model's real window (capping it
  would mislead every other client), and a 413 cannot be answered as text, because the body is not
  read then. A Russian conversation passes 4 MiB at roughly 600–800k tokens. The live Dictator retry
  shows whether it trims well below `context_length`.
- The new Redis key starts empty: if the gateway catalog is unreachable during the first hour after
  a deploy, new instances have no last good copy and the paid routes answer 503 until it is back.
  Accepted in review as unlikely and short.

## Verification

- `pnpm check`.
- After deploy: `curl -H "Authorization: Bearer <key>" https://api.gipiti.ru/v1/models` shows the
  fields; the owner retries the long Dictator conversation.
