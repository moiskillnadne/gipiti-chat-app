---
status: done
date: 2026-12-31
branch: fix/chat-reload-small-bugs
---

# Мелкие баги чата после перезагрузки

## Goal

Three bugs of the website's chat, each reproduced in the running app first:

1. After a reload in the middle of an answer an empty assistant block stands above the real one.
2. The sidebar keeps the placeholder title of a new chat until a reload.
3. A stored answer says «Думал 0 с» (the old card only, flag `isAnswerStepsEnabled` off).

## Causes and changes

1. The server writes `data-modelId` before `start`. On a resume the AI SDK starts a new message when
   `start` brings another id, and the message made for the first part stays. `components/chat-transport.ts`
   puts `start` first on a resumed stream. The server's stream and API v1 are not touched.
2. The title is generated in `after()`, so after the refresh at the end of the turn.
   `components/follow-chat-title.ts` reads the history up to four more times (15 s) after the first turn,
   while the title is still the placeholder. The placeholder rule moved to `lib/chat/placeholder-title.ts`,
   shared by the server and the browser.
3. The time of a stored run is not kept anywhere, and the card counted from its own mount.
   `components/tool-run-renderer.tsx` leaves the time out until it has seen the run working.

## Risks

- `prepare-chat-turn.ts` is on the money path: only the placeholder expression moved. The
  characterization tests of the chat POST pass unedited.
- A media turn has no `start`: any other part ends the wait, so nothing is held back.

## Verification

Unit tests for each fix, e2e in `chat-reconnect.test.ts` (phone and desktop) and `chat-history.test.ts`,
`pnpm check`, and the same live scenarios with a real model before and after.
