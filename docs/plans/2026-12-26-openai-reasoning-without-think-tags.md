---
date: 2026-12-26
status: done
branch: fix/openai-reasoning-without-think-tags
---

# OpenAI reasoning without think tags

## Goal

OpenAI models that obey our system prompt are sometimes cut off in the middle of the answer with
"Invalid prompt: your prompt was flagged as potentially violating our usage policy". The prompt
is the cause: `reasoningPrompt` orders all 15 OpenAI text models to write their reasoning in
`<think></think>`, and OpenAI blocks attempts to extract reasoning. Stop asking for it and show
the models' own reasoning summaries instead.

## What was measured (2026-12-26, dev key, about $0.88)

Real system prompt and tool definitions, canned tool results, thinking on `auto`.

| Model | Tag prompt: refused | No tag prompt: refused |
| --- | --- | --- |
| gpt-5.4-nano | 24 of 149 turns | 0 of 64 |
| gpt-5.4-mini | 3 of 24 | 0 of 14 |

- Every refusal came while the model was writing the final answer with its `<think>` block, on a
  turn that had called `webSearch`: 27 of 98 such turns, against 0 of 58 without the tag order.
  Turns without a search were never refused (0 of 75).
- Sending the extracted reasoning back on the next step is not the cause: without it nano was
  still refused (5 of 40), and with the tags left in the text too (6 of 40).
- gpt-5.5 and gpt-5.6-sol also obey the tag order (1 run each, not refused: too few to judge).
- gpt-6-luna, gpt-5.6-luna, gpt-6.1-terra (50 runs) and the other GPT-6 models, gpt-5.6-terra and
  gpt-codex-5.3 (1 or 2 runs each) ignore the tag order, so in `auto` they show no reasoning.
- With `reasoningSummary: "auto"` all 15 models accept the request. gpt-6-luna, gpt-5.6-luna,
  gpt-6.1-terra, gpt-6-sol, gpt-5.6-terra, gpt-5.6-sol and gpt-5.5 returned a summary.
  gpt-6-astra and gpt-6.1-sol reasoned (about 100 tokens) but gave none in their single run; the
  other models did not reason on that easy question. gpt-5.4-nano and gpt-5.4-mini never reason
  by default (0 reasoning tokens), so they have nothing to summarise.
- Production: the gateway metrics show no request to nano, mini, gpt-5.5 or gpt-5.6-sol in 30
  days, so no user was hit. The logs have no such refusal either; their oldest `/api/chat` errors
  are from early December.

## Changes

- `lib/ai/prompts.ts`: every reasoning model gets `nativeReasoningPrompt`; delete
  `reasoningPrompt`.
- `lib/ai/models.ts`: delete `usesReasoningTagMiddleware`; `getProviderOptions` sends
  `openai.reasoningSummary: "auto"` for every OpenAI reasoning model, also on `auto` thinking and
  for models without a thinking picker. An explicit effort is sent as before.
- `lib/ai/providers.ts`: OpenAI models lose the `extractReasoningMiddleware` wrapper. The MiniMax
  guard stays.
- Tests: prompt never mentions `<think>` for any model; provider options for OpenAI on auto, with
  no setting and with an effort; other providers unchanged.
- `lib/messages/summarize-reasoning.ts` (moved out of `components/tool-run-renderer.tsx`): the
  collapsed reasoning row shows the bold heading of an OpenAI summary without `**`. Added after
  the review: summaries are now the default, and the row is not rendered as markdown.
- `CLAUDE.md`: gotcha 6.

## Risks

- The changed system prompt resets the prompt cache of open OpenAI chats once.
- gpt-5.4-nano and gpt-5.4-mini no longer show a reasoning block on their default settings: what
  they showed was text written on our order, not their reasoning.
- Summaries are not returned on every step, so the block may be missing on easy questions.

## Verification

- `pnpm check`.
- Live probe through the changed code (`systemPrompt`, `getProviderOptions`, `myProvider`,
  `sanitizeHistory`, `buildModelMessages`), two-turn chats with a web search in every turn: 18 turns on
  gpt-5.4-nano (10), gpt-5.4-mini, gpt-6-luna, gpt-5.6-luna and gpt-6.1-terra (2 each), no
  refusal, no literal tag in the text. Both Lunas and Terra now return reasoning for the UI block.
- Not checked: the block in a browser (it reads the same `reasoning` parts as before).
