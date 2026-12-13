---
status: done
---

# `[chat-turn] end` says `completed` for a text turn whose stream failed

## Goal

A production log review (2026-12-10..13) found that the chat's turn telemetry lies: all four failed
text turns logged `[chat-turn] end` with `outcome: "completed"`.

- `f765910ad2c0` (2026-12-12 17:37 UTC, `gpt-6-luna`): OpenAI sent a stream `error` event that the
  SDK could not parse (`AI_TypeValidationError`). `[chat-stream] turn failed` was logged, the client
  got `chat_stream:failed`, `[ALARM-USAGE]` billed $0, and the end line said `completed`.
- `3831d9ba0ac4`, `9b05a350ce78`, `fc43f0ff4c94` (2026-12-11, Gemini): `GatewayInternalServerError`
  400 on the final step. They were charged through the normal `onEnd` path (`Chat completion`,
  `------TOTAL USAGE`), and the end line said `completed`.

Make a turn whose stream failed report `errored`. `failed` stays for a route that throws before
streaming, `aborted` for stops. **Telemetry only: what a turn is charged does not change.**

## Findings (verified against the installed `ai` 7.1.1, `node_modules/ai/src/generate-text/stream-text.ts`)

1. **When `onEnd` fires after a stream error.** An `error` part that comes from the model reaches
   `onError` where the step's model stream is read (~line 3135, before the part is forwarded, and
   marked as handled so the processor does not call it again); an error the SDK injects itself (a
   rejected step request, a `prepareStep` throw) reaches `onError` in the event processor
   (`part.type === 'error'`, ~line 1731). `onEnd` is called in the processor's `flush` (~line 2005)
   when the stream closes, after every part was processed. `flush` skips `onEnd` only when the run
   was aborted (`isAborted`) or when no step was recorded / a `NoOutputGeneratedError` was seen
   (`recordedSteps.length === 0 || recordedNoOutputError != null`, ~line 1982). So **`onEnd` runs
   after a stream error whenever at least one step was recorded**: a finished step 1 and then a
   failing step 2, or a step the SDK records itself for an `error` part (`finishReason: "error"`).
   `onError` always runs before `onEnd` for the same error.
2. **Why `beginFinish` does not see the error.** `lifecycle.onStreamError()` sets `streamErrored`,
   but `beginFinish(turnUsage)` only looks at the stop signal and the usage, and `completed()` always
   reports `completed`. `streamErrored` is read only by `streamEnded()`, which settles the turn as
   errored, and by then `beginFinish` has already claimed it (`settled = true`) so `settleOnce`
   returns early. The comment on `onStreamError` even says "unless `onEnd` billed it first", which is
   the case that logged `completed`.
3. **What the SDK hands to `onEnd`** (a throwaway probe against `MockLanguageModelV3`, six cases):

   | Case | stream parts | `onEnd` event |
   | --- | --- | --- |
   | A. step 2 request rejects (the Gemini 400) | `finish-step`, `error` | `finishReason: tool-calls` (the last finished step), `stoppedBy: undefined`, total usage empty (`inputTokens`/`outputTokens` undefined), `steps: [tool-calls]` |
   | B. step 1 request rejects | `error` | not called (no step); `streamEnded` settles it as errored (already correct) |
   | C. step 2 has an `error` part then `finish` with no usage | `start-step`, `error`, `finish-step`, `finish` | `finishReason: error`, `stoppedBy: model`, `steps: [tool-calls, error]`, `finalStep` is the error step |
   | D. step 2 has an `error` part, no `finish` | same as C | same as C |
   | E. step 1 has an `error` part then `finish` | `start-step`, `error`, `finish-step`, `finish` | `finishReason: other`, single step |
   | F. step 2 stream throws mid-text | `finish-step`, the stream throws | not called, no `onError`; `consumeStream({ onError })` catches it, `streamEnded` settles it as errored (already correct) |

   So the wrong outcome comes from A, C, D and E, where `onEnd` still runs.

## Billing: which path these turns really take

Through the **normal `onEnd` path**, not `billErrored`. Both are charges of the finished steps, and
they agree on the amount whenever the gateway reports a cost (always for a gateway model, BYOK
included): both charge `sumGatewayCostUsd(steps)` over the same SDK steps.

They differ only when no step carries a gateway cost (TokenLens fallback):

- the normal path prices `finalStep.usage`, the **last** step only (SDK 6 behaviour, pinned by
  `text-chat-charge.test.ts`); when the last recorded step is the SDK's own error step (cases C, D)
  it has no usage, so the turn is billed $0 with `[ALARM-USAGE]`;
- `billErrored` (`computeErroredTurnUsage`) prices the usage **summed** over the finished steps, so
  it would bill step 1.

Also only the normal path writes the `data-usage` part into the stream; the transaction description
is `Chat completion` there and `Chat completion (error)` on the errored path.

`f765910ad2c0` ($0, `[ALARM-USAGE]`) is such a case or has no finished step with a cost: either way
both paths bill $0 for it. Gemini's three turns had gateway costs: both paths bill the same.

**Not changed here.** Routing these turns through `billErrored` would alter the TokenLens-fallback
amount (and the `data-usage` part and the description) and is a billing behaviour change, to be
decided by the owner separately. `tests/characterization/chat-post.test.ts` mocks the text handler,
so it does not pin this path; `text-chat-charge.test.ts` pins the normal path's amounts and is not
touched.

## Change

- `app/(chat)/api/chat/_lib/turn-lifecycle.ts`: `completed()` reports `errored` when the stream had
  reported an error (`streamErrored`, set by `onStreamError` and only when no stop was in effect),
  `completed` otherwise. The turn is still billed by the normal path and the settlement is resolved
  as before. Update the comments of `TurnOutcome`, `onStreamError`, `beginFinish` and `completed` to
  say that `onEnd` can still run after an error and that the outcome then is `errored`.
- No change in `text-chat.ts`, `route.ts`, `turn-diagnostics.ts` (the end line already logs
  `ctx.turnOutcome`).

Consumers of the outcome checked: `isTurnAborted` and `getLiveStopMark` look at `aborted` only for a
text turn; `persist-assistant-turn.ts` only prints it in the dropped-answer warning;
`turn-diagnostics.ts` logs it. Nothing branches on `completed` for a text turn.

## Files

- `app/(chat)/api/chat/_lib/turn-lifecycle.ts`
- `app/(chat)/api/chat/_lib/__tests__/turn-lifecycle.test.ts`
- `app/(chat)/api/chat/_lib/__tests__/text-chat-charge.test.ts` (+ fixture builders in
  `__tests__/fixtures/two-step-turn.ts`)

## Verification

- `turn-lifecycle.test.ts` (real `streamText`, the same wiring as `text-chat.ts`): "stream error,
  then `onEnd`" for cases A, C and E asserts `outcomes` is `["errored"]`, billing by the completion
  path exactly once, `billErrored` and `billAborted` never called, and the settlement resolved. Two
  existing tests that pinned `completed` for an error part / a failed step 2 request now expect
  `errored` (their billing assertions stay). A unit test of the lifecycle alone:
  `onStreamError()`, `beginFinish({})`, `completed()` gives `errored`; without the error it gives
  `completed`. A stop wins: error after a stop is still `aborted`.
- `text-chat-charge.test.ts` (the real `runTextChat`): a turn whose step 2 request fails and one
  whose step 2 has an `error` part leave `ctx.turnOutcome === "errored"` and are charged **once**,
  with description `Chat completion`, the amount of step 1's gateway cost. This pins the billing
  path as unchanged.
- The new tests fail before the fix (outcome was `completed`).
- `pnpm check`.

## Risks

- A mid-text `error` part followed by a normal `finish` (the existing "provider hiccup" test) now
  reports `errored` too. That is deliberate: the UI stream carries the `error` chunk and the client
  shows `chat_stream:failed` whatever follows, so the turn failed for the user.
- `text-chat.ts` sets no `streamRetries`, so an error never reaches `onError` and is then retried.
  If stream retries are ever enabled, the SDK calls `onError` before it decides to retry, and a turn
  that recovered would report `errored`: the lifecycle would then need to tell a retried error apart.
- Dashboards or alerts that count `outcome: "completed"` in `[chat-turn] end` will see fewer, and
  `errored` more (it already existed for turns that never reached `onEnd`).
