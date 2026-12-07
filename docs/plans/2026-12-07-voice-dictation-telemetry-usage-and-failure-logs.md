---
date: 2026-12-07
status: done
session: 197b49aa-f083-4801-8319-d2fcf6cf9a98
---

# Voice dictation telemetry: usage and failure logs

## Context

Voice dictation is live in production for the owner only (flag `isVoiceInputEnabled`). Before it is opened to more users, the owner wants to see two things in the Vercel logs:
- how often people use it;
- where and why it fails.

The open risk is the Russian networks: the browser talks straight to `wss://ai-gateway.vercel.sh`. A block there shows up as a WebSocket that never opens, or one that drops mid-stream. So each failure has to say **which step** broke and **from which country**.

What we have today is thin:
- `useVoiceFailureToast` logs `{ kind, name, code, statusCode }`. It logs only when the run ended with **no text**. A mid-stream drop that kept some words is never logged.
- A first-attempt failure that was retried is silent.
- The server logs nothing on a successful start or finish.
- `/api/log` entries carry no country.

Branch `feat/voice-telemetry`, already cut from `origin/main`.

## What gets logged

**No transcript text, no token and no session URL, ever.** User ids go only in server logs, as the other server logs already do.

### 1. Server: one line per start and per finish (`server/api/v1/voice-sessions/router.ts`)

- **Start.** `console.log("[voice] start", { userId, outcome, remainingSecondsToday?, country })`.
  - `outcome` is the result status: `started`, `rate_limited`, `daily_limit_reached`, `voice_unavailable`, `email_not_verified` or `upstream_failed`.
  - `country` comes from `context.request.headers.get("x-vercel-ip-country")`, null locally.
  - Logged in the router, because `server/modules/` must not depend on the request. The country header is read the same way `registration-geo.ts` reads it; reuse a small exported `readCountry(headers)` if one fits, otherwise read the header inline.
  - Failures use `console.warn`; `started` uses `console.log`. `upstream_failed` already has its own `[gateway-stt]` error line next to it.
- **Finish.** `console.log("[voice] finish", { userId, sessionId, durationMs, outcome, country })`, where `outcome` is `finished` or `not_found`.

These are the usage numbers: starts per day, unique users, and seconds dictated.

### 2. Client: one summary event per dictation (new `components/composer/voice/voice-run-telemetry.ts`)

A pure function `describeVoiceRunForLog(run, { failure, outcome, textLength })` returns:

```
{
  outcome: "completed" | "cancelled" | "nothing_heard" | "failed",
  failureKind?: "microphone" | "session" | "stream",
  failureStage?: "microphone" | "start" | "connect" | "mid_stream",
  //   connect   = stream failed before the gateway answered (hasOpened false)
  //   mid_stream = it had answered
  errorName?, errorCode?, statusCode?,   // via describeErrorForLog
  attempts: number,                       // sessions started in this run
  retriedAfter?: "start" | "connect",     // a first attempt failed and was retried
  streamedMs: number,                     // getVoiceRunDurationMs
  totalMs: number,                        // from the click to the end
  didFinalizeTimeOut: boolean,
  hadText: boolean,                       // a boolean only, never the text or its length
  model: string,                          // VOICE model id from the session
}
```

- `VoiceRun` gets three fields: `attempts`, `startedAtMs` and `retriedAfter`. They are set in `voice-run-executor.ts`:
  - `attempts += 1` on each `startVoiceSession`;
  - `retriedAfter` on a `retry` outcome;
  - `startedAtMs` in `createVoiceRun`.
- `completeRun` in `use-voice-dictation.ts` sends **one** beacon per run:
  - `clientLog.error("Voice dictation failed", …)` when there is a failure, even if text was kept;
  - otherwise `clientLog.info("Voice dictation ended", …)`.
  - A run that was cancelled by unmounting (a chat switch) is logged as `cancelled` too.
- `useVoiceFailureToast` stops logging, so a failure is not counted twice; it only shows the toast.
- The `start()` path that fails at `new AudioContext()` logs a `failed` / `microphone` event through the same helper.

Volume: one beacon per dictation. That is at most 40 per user per day under the existing limits.

### 3. `/api/log`: country on every entry (`app/api/log/route.ts`)

The route's context object gains `country: request.headers.get("x-vercel-ip-country")`. Every client log benefits, voice included. That gives a client failure its country without sending a user id from the browser.

## Reading the numbers

These go into the plan doc and the CLAUDE.md voice bullet:
- **Vercel runtime logs**, query `[voice] start` (usage) and `Voice dictation failed` (failures, filter by `failureStage` / `country`). I can pull them with the Vercel MCP `get_runtime_logs`.
- **The `VoiceSession` table** keeps 30 days of exact usage: sessions per day, distinct users, `sum(used_seconds)`. Add one documented SQL query; an admin-dashboard page is a possible follow-up, not part of this change.

```sql
-- Sessions per UTC day, distinct users and dictated seconds (last 30 days).
SELECT date_trunc('day', created_at) AS day,
       count(*) AS sessions,
       count(DISTINCT user_id) AS users,
       sum(coalesce(used_seconds, reserved_seconds)) AS seconds
FROM "VoiceSession"
GROUP BY 1
ORDER BY 1 DESC;
```

Final summary fields (second commit): `outcome`, `failureKind`, `failureStage`, `errorName`, `errorCode`, `statusCode`, `attempts`, `hasSocketOpened`, `sessionId`, `stopReason` (`user` | `limit` | `device` | `pagehide`), `retriedAfter`, `streamedMs`, `totalMs`, `didFinalizeTimeOut`, `hadText`, `model`. `failureStage` follows `hasSocketOpened` (the real socket `open`, via the `webSocket` option of `createGateway`), while `hasOpened` (first stream part) still drives the retry. A hung socket never errors: filter `hasSocketOpened: false` with a `sessionId` (no connect timeout in this change). A stop where the gateway heard nothing (`AI_NoTranscriptGeneratedError`) ends as `nothing_heard`. A closed tab logs from `pagehide` through the same once-guard, as `cancelled`.

Departures from this plan: `describeVoiceRunForLog` takes `hadText` (a boolean), as the task said, not `textLength`; `VoiceRun` also got `model` and `hasLogged` (the once-per-run guard shared by `completeRun` and the unmount path).

## Files

- `server/api/v1/voice-sessions/router.ts`: start and finish lines.
- Possibly `server/modules/auth/registration-geo.ts`: export the country reader (or read inline).
- `app/api/log/route.ts`: the `country` field.
- `components/composer/voice/voice-run.ts`: the new run fields.
- `components/composer/voice/voice-run-executor.ts`: count attempts and record retries.
- `components/composer/voice/voice-run-telemetry.ts` (new) and `__tests__/voice-run-telemetry.test.ts`.
- `components/composer/voice/use-voice-dictation.ts`: the summary beacon in `completeRun`, the unmount path and the `AudioContext` failure.
- `components/composer/voice/use-voice-failure-toast.ts`: toast only.
- Tests:
  - router test for the log lines, if a router test file exists, asserting no token in the output;
  - `app/api/log` test for `country`, if one exists;
  - executor tests updated for `attempts` / `retriedAfter`.
- `CLAUDE.md`: one sentence in the voice bullet on the logs and where to read them. Plan doc `docs/plans/2026-12-07-voice-telemetry.md`, `status: done` at the end.

## Order of work

1. Copy this plan into the worktree's `docs/plans/` (the hook writes to the main checkout).
2. Sonnet implements, then runs `pnpm check`. One commit: `feat(voice): usage and failure telemetry`.
3. Opus reviews:
   - nothing sensitive in any log;
   - exactly one event per run (no double counting with the toast, StrictMode, retries);
   - stage classification is correct.

   Sonnet fixes the findings.
4. Local check in the browser pane with the fake mic: one dictation each that ends normally, is cancelled, and fails at connect (block `ai-gateway.vercel.sh` via a patched `WebSocket`). Read the dev-server output for the `[voice]` lines and the `[CLIENT …]` beacons.
5. Push and open a PR to main.

## Risks

- **Double counting**: `completeRun` can be reached once per run only (guarded by `activeRunRef`). The unmount path is separate and must not also go through `completeRun`; the review checks this.
- **Privacy**: `describeErrorForLog` already strips messages. The new helper must never take the transcript, only `hadText`.
- **`/api/log` country is IP-based**: VPN users show the VPN's country. That is still the signal we want (what the network path looks like).

## Verification

- `pnpm check` green.
- Unit tests for `describeVoiceRunForLog`: completed; cancelled; connect failure (`hasOpened` false); mid-stream failure with text kept; retry recorded; no text field in the output.
- Browser run as in step 4, with the log lines quoted in the PR.
- After deploy, I read production logs for `[voice]` with the Vercel MCP.
