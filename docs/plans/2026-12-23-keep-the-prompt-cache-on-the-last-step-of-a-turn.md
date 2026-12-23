---
date: 2026-12-23
status: done
branch: fix/final-step-cache-openai
---

# Keep the prompt cache on the last step of a turn

## Goal

The last step of a turn that used all its steps still ends with text, and reads the cached
prompt instead of writing it again.

## What we found

- The production evidence (three 12-step Opus 5.5 turns with 0 cached tokens on step 12,
  2026-12-16 and 2026-12-21) comes from the 2026-12-15 deployment, where the last step
  removed the tools. #424 (deployed 2026-12-22 16:55 UTC) already keeps the tools for
  Anthropic and sends `toolChoice: "none"`. No turn has reached the step limit since.
- Anthropic's docs say a `tool_choice` change invalidates the messages cache. Probes through
  the gateway show that `none` does not: the last step reads everything the step before it
  read and wrote.

Probes: four steps, one tool call per step, about 7k tokens per tool result, a fresh prefix
per run, `providerOptions.gateway.caching: "auto"`. "Kept" means the last step read the whole
prefix of the step before it.

| Last step | Anthropic | OpenAI | Gemini |
| --- | --- | --- | --- |
| Tools removed (`activeTools: []`) | lost | lost | lost |
| Tools kept, `toolChoice: "none"` | kept | kept | lost |
| Tools kept, choice untouched | kept | kept, but the model may still call | kept |

- Anthropic: Opus 5.5 (`anthropic` and `bedrock` hosts), Opus 5.6, Sonnet 5.5. Without the
  reminder the model made no call under `none` and did call with the choice untouched.
- OpenAI: gpt-6.3-astra, 6.2-sol, 6.1-sol, 6-luna (`openai` and `azure` hosts), 5.6-terra,
  5.5, 5.4-mini, 5.3-codex. With the choice untouched, gpt-6-luna called a tool despite the
  reminder.
- Gemini (3.8 Flash, 4 Hydrogen): `none` read 0 in 5 of 5 runs, the untouched choice read the
  prefix in 5 of 5. Under `none` without the reminder both models still called a tool, and
  the AI SDK failed the run with `ToolChoiceViolationError`.

## Changes

1. `app/(chat)/api/chat/_lib/final-step.ts`: one predicate that says which providers keep
   their tools (Anthropic and OpenAI, by the registry's `provider`); doc comment updated.
2. `app/(chat)/api/chat/_lib/handlers/text-chat.ts`: `shouldKeepTools` uses the predicate.
3. Tests: `final-step.test.ts`, `text-chat-final-step.test.ts`.
4. `docs/ops/prompt-cache.md`: the last-step paragraph.

## Decisions

- **Gemini keeps losing the tools.** The only way to keep its cache is to leave the choice
  untouched, which needs a guard that refuses the tool call and one more step for the answer.
  No Gemini turn reached the step limit in a week of logs.
- **Other providers are unchanged**: not probed.

## Order of work

Tests and predicate, handler, docs, review, `pnpm check`.

## Risks

- An OpenAI model that refuses `tool_choice: "none"` would fail the last step. 7 of the 15
  OpenAI models were not probed: gpt-6.2-astra, 6.1-terra, 6-astra, 6-sol, 5.6-sol,
  5.6-luna, 5.4-nano. Every generation has a probed model.

## Verification

- `pnpm vitest run "app/(chat)/api/chat/_lib/__tests__"` (includes `prompt-prefix.test.ts`).
- `pnpm check`.

Done 2026-12-23: 43 files, 542 tests passed; `pnpm check` with the build passed. The probes
send the same settings as `prepareFinalStep` through `generateText`; the chat handler itself
was not run against the live gateway with an OpenAI model after the change.
