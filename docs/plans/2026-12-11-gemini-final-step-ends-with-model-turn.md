---
status: done
---

# Gemini web-search turns fail on the last step: the prompt ends with a model turn

## Goal

Chat turns on Gemini 4 models with web search fail in production after many tool steps
(Vercel logs, 2026-12-11 10:15–11:06 UTC, chats on gemini-4-carbon and gemini-4-argon): the
gateway answers 400 `Requests ending with a model turn are not supported.` (vertex and google),
the client gets `chat_stream:failed`, the stored answer has reasoning and tool parts but no text,
and the user is charged for the finished steps.

## Findings

1. **The 400.** `prepareStep` in `app/(chat)/api/chat/_lib/handlers/text-chat.ts` runs on the
   last step `isStepCount(stepLimit)` allows (`stepNumber >= stepLimit - 1`). When the previous
   step wrote no text it disabled the tools and pushed the "final answer" reminder as an
   **assistant** message. The prompt of that step therefore ended with a model turn, which Gemini
   refuses (and which Anthropic treats as a prefill, refused by its newer models). The reminder
   has been an assistant message since the chat endpoint refactor; it only fires when a turn uses
   every step, which a web-search turn on a reasoning model does (12 steps, the cap).
   It also mutated the SDK's `messages` array with `push`.
2. **The signature warning.** `providerOptions.{google,vertex}.thoughtSignature` is removed on
   purpose when a stored chat is loaded (`stripThoughtSignature` in `prepare-chat-turn.ts`,
   GIPITI-82): signatures are backend-specific and the gateway routes a Gemini model to vertex or
   google at random, so a replayed signature from the other backend failed with "Corrupted thought
   signature". Signatures of the running turn stay in memory in `streamText`. Since the provider
   code behind the gateway was updated (seen from 2026-12-10, together with our AI SDK 7.1.1
   upgrade) it injects Google's documented `skip_thought_signature_validator` sentinel for such
   replayed calls and logs a warning. The warning is expected and does not fail a request; the
   400 is finding 1. No change here.
3. **The `[MESSAGE_VALIDATOR]` line** is the fallback text added to the stored answer of the failed
   turn. Its `stepCount` is the number of messages being saved, not the number of steps.

## Change

- New `app/(chat)/api/chat/_lib/final-step.ts`: `prepareFinalStep({ stepNumber, stepLimit,
  messages })`. On the last step it returns `activeTools: []` and the messages with the reminder
  appended as a **user** message (a new array, the input is not mutated). The reminder asks for
  the answer in the user's language, because the last user turn is now this English text.
- The last step always runs without tools, also when the previous step wrote some text next to its
  tool calls. Reaching the last step means the previous step called tools; tool calls made on the
  last step are never read by the model, so the old "has text" exception could end a turn with no
  answer.
- `text-chat.ts` calls `prepareFinalStep` from `prepareStep`.

## Billing

Unchanged. A text turn whose stream fails without a stop is charged for its finished steps
(`billErrored` → `billFinishedSteps`), which is how the failed turns were charged 0.24–0.69 USD.
With this fix those turns get their final text step instead of failing. Whether a failed text
turn with no answer should be charged at all is a product decision for the owner (media turns
charge nothing on failure); this change does not touch it.

## Files

- `app/(chat)/api/chat/_lib/final-step.ts` (new)
- `app/(chat)/api/chat/_lib/handlers/text-chat.ts`
- `app/(chat)/api/chat/_lib/__tests__/final-step.test.ts` (new)

## Verification

- `final-step.test.ts`: the pure function (last step only, user role, input not mutated), and a
  `streamText` run with a mock model that calls a tool on every step: the prompt of the last step
  ends with the user reminder and offers no tools, and the turn ends with text. Fails before the
  fix (the last prompt ended with an assistant message).
- `pnpm check`.

## Risks

- A model may still ignore `activeTools: []`; the SDK then has no tool to run and the turn ends as
  before (the message validator adds the fallback text).
- Gemini sees a user text turn after function responses; that is an ordinary new user turn for it.
