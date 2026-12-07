---
status: in-progress
branch: feat/voice-input
design: https://claude.ai/artifact/X6wvgiSsHqd2hV65G6mWfH (artboard «★ Итог · A с живым текстом» + «Ошибки и пограничные состояния»)
---

# Voice input in the composer (live dictation)

## Goal

The user dictates a prompt; the words appear in the composer's textarea **while they speak**
(interim text grey, settled text ink), and stay there for editing. Nothing is ever sent
automatically. Free for users; abuse is bounded by limits.

## Decisions (owner, 2026-12-06)

| # | Decision |
|---|----------|
| D1 | Design: variant A (outlined mic button left of «Отправить») + from B: real level waveform and the hint «Esc — отмена · Enter — готово». Live text as in the «Итог» artboard. Mobile: tap only (no hold-to-talk), buttons 44 px. |
| D2 | Engine: Vercel AI Gateway **streaming** speech-to-text. It exists only in AI SDK 7, so `ai@7` / `@ai-sdk/gateway@4` are installed **under aliases, used only by the voice feature**; chat stays on `ai@6`. If the team has no gateway access to streaming STT (beta), fall back to phrase-by-phrase batch transcription on ai 6 (see Fallback). |
| D3 | Model: `microsoft/mai-transcribe-2-streaming` (24 kHz), fallback `google/gemini-3.5-transcribe-live` (16 kHz only). Chosen by the spike below. One config object `{ id, sampleRateHz }`, easy to change. |
| D4 | Price: free. No balance check, no `Transaction`. |
| D5 | Limits: one recording ≤ 3 min (auto-stop then finalize), ≤ 60 min per account per UTC day, signed-in users with a verified email only. |
| D6 | Delivery: branch `feat/voice-input`, atomic conventional commits, PR to `main`, never merged by the agent. |

## Spike result (2026-12-06, real gateway calls, `scratchpad/sdk7-spike`)

- Install **one** alias: `"ai-v7": "npm:ai@7.1.1"`. It brings its own nested `@ai-sdk/gateway@4.0.163`
  and provider packages; ai 6 + gateway 3 stay as they are. Do **not** alias gateway 4 separately
  (two copies in the browser bundle). Import `gateway`, `createGateway`, `streamTranscription`
  from `ai-v7` only.
- Server: `gateway.experimental_transcription.getToken({ model, expiresAfterSeconds })` →
  `{ token: "vcst_…", url, expiresAt }`. Single use, bound to one model, TTL default 60 s, max 300 s
  (TTL limits connecting, not the session length).
- Browser: `streamTranscription({ model: createGateway({ apiKey: token }).transcription(id),
  audio: ReadableStream<Uint8Array>, inputAudioFormat: { type: "audio/pcm", rate }, abortSignal })`.
  Plain browser `WebSocket` (token in the subprotocol). Closing the audio stream ends the session.
  `fullStream` parts: `transcript-delta { delta }` (append), `transcript-partial { text }`
  (revisable live text), `transcript-final { text }` (commit), `finish`, `error`. Errors throw
  `GatewayInvalidRequestError`. No usage/cost comes back: account by our own duration.
- Audio: raw PCM16 LE mono, no header; 24 kHz for mai/openai/elevenlabs, **16 kHz for Gemini**.
- Bundle: `streamTranscription` + `createGateway` ≈ 309 KB min / 84 KB gzip → dynamic `import()`
  on the first mic click only.
- Results on Russian TTS with English terms: all 7 streaming models reachable with our key (no beta
  gate). mai-transcribe-2-streaming: first event 1.2 s, final 0.2 s after audio ends, clean Russian
  and terms (GIPITI → "GPT"); Gemini live: best accuracy but 3.5 s tail, $0.009/min; OpenAI
  realtime models $0.017/min and mangle English terms; grok first event 5 s; gpt-transcribe not
  live. mai streaming price is not in the catalog (its batch sibling is $0.0017/min) — PR notes it.
- **Browser smoke (gate 0, done 2026-12-07)**: a page on `http://127.0.0.1` fetched a token from a
  local server and streamed 24 kHz PCM through `streamTranscription` in Chromium: first partial at
  1.6 s, a new partial every ~0.3 s, final right after the audio ended. Semantics observed:
  `transcript-delta` = newly **committed** text appended to what was committed before;
  `transcript-partial` = the current **uncommitted tail after** the committed text (it may start
  mid-word, e.g. "ала про…"), not the full text; `transcript-final` = the full text of the whole
  session. Display = `committed + partial`; on final, replace with `final.text`.

## Architecture

```
browser                                   our server (v1, ai 6 world)            AI Gateway
───────                                   ──────────────────────────             ──────────
click mic: AudioContext (native rate) + getUserMedia  (permission prompt first)
         ─► POST /api/v1/voice-sessions ─► rate limit, auth, verified email (DB), flag,
                                            reserve budget (tx + advisory lock), commit,
                                            mint single-use STT token (ai 7, 5 s timeout) ──► token
          ◄─ { id, token, model, sampleRateHz, maxDurationSeconds, … }
worklet resamples → PCM16 LE ─────────── streamed with the token ───────────────► realtime STT
          ◄──────────────────────────── transcript deltas / partials / finals ◄──
✓ / Esc / limit ─► close audio stream, wait final (≤ 2 s)
             ─► POST /api/v1/voice-sessions/{id}/finish { durationMs }  (best effort,
                keepalive on pagehide; durationMs 0 when the socket never opened)
```

The audio never passes through our functions (Vercel functions cannot hold a WebSocket,
and a 4.5 MB body cap applies). The server only authorises and accounts.

### Budget accounting

Table `VoiceSession` (migration `0053_voice_session.sql`, hand-written, journal entry **and**
`meta/0053_snapshot.json` like 0050–0052; re-check the number against `main` before the PR):
`id uuid pk`, `user_id uuid fk User on delete cascade`, `model varchar(128)`,
`created_at timestamp`, `reserved_seconds int`, `used_seconds int null`,
`finished_at timestamp null`. Index `(user_id, created_at)`. Schema next to the others in
`server/db/` following their naming.

- Order in `startVoiceSession`: rate limit (`checkVoiceSessionStartRateLimit`, Upstash,
  fail-open, 30 starts / 10 min) → flag `isVoiceInputEnabled` → `emailVerified` read from
  the DB (as `submit-quiz.ts` does) → **transaction**: `pg_advisory_xact_lock(
  hashtextextended('voice-session:' || userId, 0))`, read the caller's sessions of the current
  UTC day (`dayStart`/`resetAt` computed in JS, passed as parameters): `count` and
  `sum(coalesce(used_seconds, reserved_seconds))`; refuse 429 `daily_limit_reached` when
  `count >= MAX_VOICE_SESSIONS_PER_DAY (40)` or `remaining < MIN_SESSION_SECONDS (10)`;
  insert with `reserved_seconds = min(180, remaining)` → commit → mint the token **outside**
  the transaction (AbortSignal 5 s); if minting fails delete the row and answer 502.
- `maxDurationSeconds` in the answer = `reserved_seconds`; the client auto-stops there
  (warning 15 s before).
- Finish: `durationMs` int 0..600 000; `used_seconds = least(reserved_seconds,
  ceil(durationMs / 1000))`, only for the caller's own unfinished row; a second call answers
  the same. Refunds never touch the per-day **session count** cap.
- Abuse bound: a hand-written client can call `finish(0)` and keep streaming, and the token
  TTL (60 s) only limits connecting. Worst case = 40 sessions/day × the provider's maximum
  session length (unknown). Accepted risk for a free feature behind a flag; noted in the PR
  with a suggestion to set a gateway budget for the model.
- Cleanup: the hourly `cleanup-payment-intents` cron also deletes `VoiceSession` rows older
  than 30 days.

### Feature flag

`isVoiceInputEnabled` in `server/flags.ts` with `identify: identifyUser` (like `isTopupEnabled`)
so the owner can allowlist himself in production first; default **false**. Registered in
`app/.well-known/vercel/flags/route.ts`. Read in the server components that render `<Chat>`
(`app/(chat)/chat/[id]/page.tsx` — both places — and `app/(chat)/chat/page.tsx`) and passed as
a boolean prop `Chat → MultimodalInput` (`isVoiceInputEnabled`). The `MultimodalInput` memo
comparator ignores other props; fine for a per-render constant, say so in a comment. Also
checked by `POST /voice-sessions` (403 `voice_unavailable`). `GET /config` is **not** changed.

### API v1 (contract first, `server/api/v1/voice-sessions/`)

- `POST /voice-sessions` (no body, `{}`) → 201 `{ id, token, model, sampleRateHz,
  maxDurationSeconds, remainingSecondsToday, expiresAt }`. `callerAccess("required")`.
- `POST /voice-sessions/{sessionId}/finish` `{ durationMs }` → 200 `{ remainingSecondsToday }`;
  404 (`notFoundError`) for a missing or foreign session.
- Errors follow the one-code-per-map pattern (`_schemas/upload.ts`, `quiz.ts`): one
  `TOO_MANY_REQUESTS` with `data: { reason: openEnum(["rate_limited","daily_limit_reached"]),
  retryAfterSeconds?, resetAt?, limitSeconds? }`, one `FORBIDDEN` with
  `openEnum(["email_not_verified","voice_unavailable","cross_site_request"])`,
  `unauthorizedError`, `upstreamError`, `notFoundError` from `_kit/common-errors.ts`. Reason
  lists in `_schemas/voice-session.ts`, error maps in `_schemas/voice-session-errors.ts`.
- `pnpm api:spec`; `caller-access-http.test.ts` gets body entries (`{}`,
  `{ durationMs: 1000 }`) and `isVoiceInputEnabled` in its `@/server/flags` mock. Additions
  only, called by the web in the same PR → no `api-unreleased-change` label expected.

### Server code

`server/modules/voice/` (no `next`, `@orpc/*`, `server/api/`):
- `voice-config.ts` (also `VOICE_SESSION_RETENTION_DAYS = 30`, `MAX_REPORTED_DURATION_MS`, `utcDayBounds`) — `VOICE_STT_MODEL = { id: "microsoft/mai-transcribe-2-streaming",
  sampleRateHz: 24000 }`, `MAX_RECORDING_SECONDS = 180`, `DAILY_VOICE_SECONDS = 3600`,
  `MAX_VOICE_SESSIONS_PER_DAY = 40`, `MIN_SESSION_SECONDS = 10`, `TOKEN_TTL_SECONDS = 60`.
- `start-voice-session.ts`, `finish-voice-session.ts` — result unions; `queries/`.
- `server/integrations/gateway-stt/mint-token.ts` — the **only** value importer of `ai-v7` on
  the server. New rule `ai-sdk-v7-isolation` in `tests/architecture/rules.ts`: a value import of
  `ai-v7` is allowed only from `server/integrations/gateway-stt/` and `components/composer/voice/`
  (type imports anywhere). `import-graph.ts` DOES collect dynamic `import("ai-v7")` as a value
  import, so the client folder is allowed explicitly. The mint waits 5 s through a race, because
  `getToken` takes no abort signal.
- Logs never contain the token or transcript text.

### Client

- `client/shared/api/voice-session.ts` — `startVoiceSession()`, `finishVoiceSession(id,
  durationMs, { keepalive })` over the v1 client; refusal texts under `api.*` in
  `messages/ru.errors.json` (`voiceDailyLimit` with reset time, `voiceUnavailable`,
  `voiceEmailNotVerified`), listed in `domain-error-keys.ts`, mapped by
  `voice-error-message.ts` like `upload-error-message.ts`.
- `public/voice/pcm-worklet.js` — AudioWorklet: takes the device's native rate, resamples
  (linear) to the session's `sampleRateHz`, emits PCM16 LE mono chunks of ~100 ms plus an RMS
  level. Loaded with `audioWorklet.addModule("/voice/pcm-worklet.js")`.
- `components/composer/voice/` (UI and hooks only, each file < 200 lines):
  - `use-voice-dictation.ts` — state machine `idle → starting → recording → finalizing → idle |
    error`. In the click handler: create `AudioContext()` at the native rate (iOS gesture) →
    `getUserMedia({ audio: { echoCancellation, noiseSuppression } })` → `startVoiceSession()` →
    dynamic `import("ai-v7")` → `streamTranscription` with a `ReadableStream` fed by the worklet.
    Token/handshake failure → `finish(0)` and **one** retry with a new session. Timer from
    `performance.now()`. Auto-stop at `maxDurationSeconds`. Track `ended` / AudioContext
    interrupted → finalize. Unmount → abort + `finish`. `pagehide` → `finish` keepalive.
  - `voice-transcript.ts` (pure, unit-tested) — reducer over stream parts: `delta` appends to
    `committed` and clears `interim` (the old partial covered the text just committed; the next
    partial, which arrives in the same tick, refills it), `partial` replaces `interim`, `final`
    sets `committed = final.text`, `interim = ""`. Rendered text = `committed + interim`.
  - `voice-text-merge.ts` (pure, unit-tested) — inserts at the caret captured at start (end of
    text when the textarea was not focused), spaces at the seams, returns `{ value, caret }`;
    cancel restores the original value.
  - `voice-button.tsx` — outlined mic 34 px (44 px on touch), 8 px gap before send,
    `aria-label` «Голосовой ввод» / «Остановить запись», `aria-pressed`; disabled with a
    tooltip when unsupported (`isSecureContext && navigator.mediaDevices?.getUserMedia &&
    "AudioWorkletNode" in window`); not rendered when the flag is off.
  - `voice-recording-bar.tsx` — dot, timer, level bars (static bar under
    `prefers-reduced-motion`), hint «Esc — отмена · Enter — готово» (desktop only), ✕ and ✓,
    «Дописываем последние слова…» while finalizing, `aria-live="polite"` region.
  - Device errors (permission denied, no device, device busy `NotReadableError`, unsupported,
    nothing heard, network) → toasts with `chat.input.voice.*` keys in `messages/ru.json`.
- `multimodal-input.tsx` (480 lines today): extract the actions row (tools + mic + send/stop)
  into `components/composer/composer-actions.tsx` so the file shrinks; wire the hook. While
  recording: textarea `readOnly`, `input` = merged committed + interim (interim is **not**
  written to the draft: the draft effect skips while recording, then saves the final text);
  `disableKeyboardSubmit`; Enter = finish and Esc = cancel through a document `keydown`
  listener active only while recording; send disabled. Caret restored with
  `setSelectionRange` in a layout effect after finishing (no focus on touch devices).
- Chat switch while recording/finalizing: the hook remembers `startChatId`; once `chatId`
  differs it stops calling `setInput` and writes the final text to
  `writeInputDraft(startChatId)` only.
- **As built (frontend commit)** — departures from the text above:
  - `input` is **never** written while dictating: the textarea shows
    `mergeVoiceText(originalValue, insertion, transcript)` (read-only, text transparent) and
    `VoiceLiveText` draws ink + grey over it. So cancel restores the original with nothing to undo
    and the draft effect needs no "skip while recording" branch (interim text cannot reach it).
  - The hook is split: `use-voice-dictation.ts` (phases), `voice-run-executor.ts` (microphone,
    sessions, one retry), `voice-audio-capture.ts` (worklet → `ReadableStream`), `use-voice-composer.ts`
    (caret capture, merge, chat switch, announcements), `use-voice-keyboard.ts` (Esc/Enter).
  - The worklet keeps up to 10 s of audio until `{type:"config", targetSampleRateHz}` arrives, because
    the rate is known only after `POST /voice-sessions`; the capture also replays the audio of a
    failed first connection into the retry session, and flushes its last partial chunk on finish.
  - `ComposerActions` and `useComposerFiles` (picker + drag and drop) were extracted from
    `multimodal-input.tsx` (480 → ~400 lines).
  - The mic button keeps focus in the textarea (`onMouseDown` preventDefault) so the caret at the
    start is the caret the text lands on.
- Allowed while the model answers; sending waits as usual. Works for image/video models too.
- Client errors go through `clientLog` without transcript text.

## Order of work

0. **Gate**: `pnpm add ai-v7@npm:ai@7.1.1`, `pnpm check` (typecheck + build) green; a tiny
   throwaway browser page on `localhost` mints a token and streams the spike PCM through a
   real `WebSocket` (subprotocol handshake, Origin) — proves the browser path before the rest.
1. Backend (Sonnet): migration + schema, module, integration, flag, rate limiter, contract +
   router, cron cleanup, architecture rule, unit tests, integration test (budget sum, count cap,
   `min(180, remaining)`, finish idempotency and lower-only, foreign 404), `pnpm api:spec`.
   Commit `feat(api): voice sessions for live dictation`.
2. Frontend (Sonnet): worklet, client API, pure utils + tests, hook, button, bar, composer
   extraction and wiring, strings, flag prop from the pages. Commit `feat(chat): live voice
   dictation in the composer`.
3. Opus review of the whole diff → fixes by Sonnet until approved.
4. `pnpm check`; `pnpm test:integration`; Playwright e2e with Chromium fake media
   (`--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<wav>`), the POST
   mocked with `page.route` and the gateway with `page.routeWebSocket`; manual check in the
   browser pane on the local dev server with the flag forced on; screenshots.
5. CLAUDE.md (endpoints list, cron, client section), plan `status: done`, push, PR.

## Risks

- **Two AI SDK majors**: TS 5.8 vs types built with newer TS (`skipLibCheck` hides only
  `.d.ts` internals) → gate 0. Isolation enforced by the architecture rule.
- **Browser path unproven** (only Node tested) → gate 0.
- **mai streaming price not in the catalog**; batch sibling is $0.0017/min. Owner checks it in
  the gateway dashboard.
- **152-FZ**: audio goes through Vercel to Azure (US), as chat text already goes abroad; we
  store no audio. Noted in the PR.
- **iOS Safari**: gesture-bound AudioContext; background suspends audio → finalize.
- **Abuse**: see Budget accounting.

## Verification

- `pnpm check`; `pnpm test:integration` on local `gipiti_test`.
- Unit: transcript accumulator, merge util, error mapping, budget arithmetic, contract snapshot,
  caller-access, architecture rule, `http.test.ts` unaffected (`/config` unchanged).
- E2E: fake mic + mocked gateway: record → live text → ✓ → text stays → send; Esc restores.
- Manual: real mic in the browser pane against the real gateway.
