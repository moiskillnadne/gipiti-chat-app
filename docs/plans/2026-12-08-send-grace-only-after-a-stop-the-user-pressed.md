---
date: 2026-12-08
status: done
---

# Send grace only after a Stop the user pressed

## Goal

Four Playwright tests have failed on `main` since PR #355:

- `tests/e2e/chat-errors.test.ts`, the three cases "lets the user send again after …";
- `tests/e2e/chat-reconnect.test.ts`, "during the loop nothing can re-run the turn, and everything
  is back after it".

All four send a message right after the previous turn ended by itself (a failed request in the
first three, a complete answer in the fourth), and the click on send does nothing.

## Cause

Confirmed on unchanged `main`: the same 4 of 31 tests fail in the two files. The trace of the
fourth shows one `POST /api/chat`, the second click on send about 100 ms after the first answer
ended, and the second question still in the input.

PR #355 added a send grace: for 500 ms after the stop-generation button hands its slot back to
send, a click on send is ignored, so the second click of a double-click on Stop cannot send the
draft. `useSendGraceAfterStop` started that grace on **every** change of `isStreaming` from true to
false. A turn also ends that way when the answer is complete and when the request fails, and in
those cases nobody pressed Stop. A click on send in the next 500 ms was dropped without any
feedback. The tests are right and the product is wrong: a user who waits for an answer to end and
then clicks send at once loses the click.

## Rule after the fix

The grace starts only when the answer ends **and** the user pressed Stop during that answer.

- A press of Stop is remembered until the answer ends.
- When the answer ends, a remembered press starts the 500 ms grace; without one nothing starts.
- A new answer forgets an old press (a press that somehow outlived its answer must not hit the
  next one).

What the user loses: nothing that was promised. The one case the old code also covered, an answer
that ends by itself in the instant the user aims at Stop, sends the draft again as it did before
#355.

## Files

- `components/composer/send-grace.ts`: the rule as pure state (`SendGraceState`,
  `createSendGraceState`, `withStopRequested`, `withStreamingChange`) beside `isInSendGrace`.
- `components/composer/use-send-grace-after-stop.ts`: returns `{ isInSendGrace, noteStopRequested }`
  and keeps the state in a ref. The effect that sees the answer end becomes a layout effect, so
  the grace is set before the new send button can take a click.
- `components/composer/composer-actions.tsx`, `components/composer/voice/voice-recording-bar.tsx`:
  their stop buttons call `noteStopRequested` before the stop handler.
- `components/composer/__tests__/send-grace.test.ts`: unit tests of the rule.
- `CLAUDE.md`: one sentence about the grace in the voice dictation paragraph.
- `tests/e2e/chat-reconnect.test.ts`: one new test, "a click on Send right after Stop does not
  send the draft, a later one does". The hook's wiring has no unit test (the unit tests run without
  a DOM), so this is the only test that a real Stop still starts the grace. It clicks both buttons
  inside the page, because clicks driven from the test process could arrive after the 500 ms.

No existing e2e test changes.

## Order of work

1. Reproduce the four failures on `main` and read the trace of the fourth.
2. Unit tests for the rule, then the pure state, then the hook and the two stop buttons.
3. The two e2e files, then the whole Playwright suite, then `pnpm check`.

## Risks

- The grace must still work after a real Stop. Covered by the unit tests of the state; the hook
  marks the press before it calls the stop handler, and the effect that sees the answer end runs
  after that.
- Two hook instances (toolbar and recording row) each see only their own stop button. They are
  never on screen together, and each row's stop and send share one slot, so a press and the click
  it protects from are always in the same instance.

## Verification

- `pnpm vitest run components/composer/__tests__/send-grace.test.ts`
- `pnpm exec playwright test tests/e2e/chat-errors.test.ts tests/e2e/chat-reconnect.test.ts --workers=2`
- The new e2e test must fail with `noteStopRequested()` removed from the stop button (checked by
  hand: the draft is sent).
- `pnpm exec playwright test --workers=2`
- `pnpm check`
