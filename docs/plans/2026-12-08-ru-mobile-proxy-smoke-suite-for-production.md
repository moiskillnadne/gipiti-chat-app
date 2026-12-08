---
date: 2026-12-08
status: done
branch: test/ru-mobile-proxy-smoke
session: 51d89d9c-fd06-4632-be0f-b0490b02149c
---

# RU mobile proxy smoke suite for production

## Context

GIPITI must work in Russia without a VPN, but the owner is in Spain. We decided to rent a
Russian mobile proxy (a real SIM of MTS / Beeline / MegaFon / T2, e.g. MobileProxy.Space,
3-hour free trial) and drive Playwright through it, so the site sees an ordinary Russian
mobile subscriber and the carrier's filtering applies. Today `playwright.config.ts` only
targets `localhost:3000`, seeds a test user in the DB and starts `pnpm dev`, so it cannot be
pointed at production. Media uploads and voice dictation do not go through the nginx
proxy in Russia at all: the browser talks to Vercel Blob and to the AI Gateway directly, so they
must be covered explicitly. We need a separate, side-effect-light smoke suite that runs against the
deployed site through the proxy and reports what it saw, ready for the trial.

Facts checked while planning:
- Russian resolvers get `gipiti.ru` → nginx proxy `193.233.231.180`, others → Vercel. The two
  paths are told apart by the response header `server`: `nginx` through the RU proxy, `Vercel`
  direct (checked with curl on 2026-12-08). With an HTTP proxy the hostname is resolved on the
  proxy's side, so the suite records which path the run actually took.
- Chromium in Playwright supports login/password only for an HTTP proxy, not SOCKS5.
- A direct scripted request to Vercel can get a 429/challenge (Bot Protection); through nginx it
  passes.

## Work location

The main checkout has uncommitted work on `feat/public-api-web-search`. Do everything in a new
worktree from `main`: `.claude/worktrees/ru-mobile-smoke`, branch `test/ru-mobile-proxy-smoke`.
Move this plan file there after the save-plan hook writes it into the main checkout.

## Files

1. **`playwright.ru-smoke.config.ts`** (new). Own config, no `webServer`, no `globalSetup`
   (never touches a DB). `testDir: ./tests/ru-smoke`, `workers: 1`, `retries: 0`,
   `trace: "retain-on-failure"`, HTML report to `playwright-report-ru-smoke/`, generous timeouts
   (test 5 min). Chromium launch args for a fake microphone fed from the voice wav (item 6). `use.baseURL` and `use.proxy` come from the env helper below. Two projects:
   `desktop` (Desktop Chrome) and `mobile` (Pixel 7 emulation, Chromium) — same network path,
   mobile layout.
2. **`tests/ru-smoke/ru-smoke-env.ts`** (new). Reads and validates env (loaded from
   `.env.local` by the config with `dotenv`, as the main config does):
   - `RU_SMOKE_BASE_URL` (default `https://gipiti.ru`, must be https)
   - `RU_PROXY_SERVER` (`http://host:port`), `RU_PROXY_USERNAME`, `RU_PROXY_PASSWORD`;
     all unset = run without a proxy (to dry-run from Spain), partially set = throw a clear
     error; a `socks5://` server with a login = throw (Chromium cannot do it)
   - `RU_SMOKE_EMAIL`, `RU_SMOKE_PASSWORD` for the account tests; unset = those tests skip
   Exports typed `RuSmokeEnv` and a `describeNetworkPath(serverHeader)` helper
   (`ru-proxy` | `vercel-direct` | `unknown`).
3. **`tests/ru-smoke/network.test.ts`** (new, no account, no writes):
   - exit IP: GET `https://ipinfo.io/json` through the proxy, attach the org/city/ASN to the
     report (informational: tells which carrier and city the modem really is)
   - landing page loads, `server` header recorded as the path, attached to the report;
     a soft expectation that the path is `ru-proxy` when a proxy is set
   - `/models` page renders
   - one-connection download of a 3 MB static file (`/images/blog/referat/image1-big.png`)
     with `request.get`, asserting the full byte count arrives (catches the "dies after
     16 KB" cut) and recording the duration
   - CloudPayments widget script (`https://widget.cloudpayments.ru/bundles/cloudpayments.js`)
     loads — the payment widget's host is reachable, without creating a payment intent
4. **Hosts that bypass the nginx proxy** are the point of the account tests: media uploads go
   from the browser straight to Vercel Blob (`blob.vercel-storage.com` for the signed `PUT`,
   `<store>.public.blob.vercel-storage.com` for reading back), and voice dictation opens a
   WebSocket straight to the AI Gateway. A shared fixture (`tests/ru-smoke/host-log.ts`)
   records every request host and WebSocket URL of a test (`page.on("request")`,
   `page.on("websocket")`, with open / close / error) and attaches the list to the report, so
   each run shows which hosts were reached directly and which failed.
5. **`tests/ru-smoke/media-upload.test.ts`** (new, needs the account; skipped without it).
   Log in with `LoginPage` (`tests/pages/auth.ts`), open a new chat, attach through the
   composer's hidden `input[type=file]` (`setInputFiles` with an in-memory buffer), never send:
   - small `.txt` (a few KB) — the baseline
   - 3 MB image: the repo's `public/images/blog/referat/image1-big.png`
   - ~9 MB image: the same PNG padded after `IEND` to just under the 10 MB chat limit (still a
     valid PNG) — the size where a mobile link that cuts long uploads fails
   For each: wait until `attachment-uploading` disappears and the item is in
   `attachments-preview` with no error toast; record the upload time; then read the file back
   from its public Blob URL with `request.get` (one connection, full byte count) and, for the
   images, check the preview `img` actually decoded (`naturalWidth > 0`).
6. **`tests/ru-smoke/voice-input.test.ts`** (new, needs the account and the
   `isVoiceInputEnabled` flag for it; skips with a note when `voice-button` is absent).
   The project's Chromium is launched with `--use-fake-ui-for-media-stream`,
   `--use-fake-device-for-media-stream` and `--use-file-for-fake-audio-capture=<wav>`, where
   the wav is a committed ~5 s Russian phrase (`tests/ru-smoke/fixtures/voice-ru.wav`, made
   with macOS `say`, 16-bit mono). Click `voice-button`, wait for `voice-recording-bar`, let
   the audio play, wait for text in `voice-live-text`, press `voice-done-button`, assert the
   composer `multimodal-input` now holds non-empty text. Record the gateway WebSocket URL,
   whether it opened, and time to first text. Uses up to a few seconds of the account's free
   daily voice budget; nothing is sent to the chat.
7. **`tests/ru-smoke/chat-stream.test.ts`** (new, needs the account):
   - long stream: new chat, send a prompt that asks for a ~1500-word answer
     (`multimodal-input`, `send-button`), wait until `send-button` is back, then assert one
     `message-assistant` with long text and no `chat-reconnect-notice` / error row. Spends a
     few rubles of the account's balance; the chat stays in its history (named as a smoke test
     in the prompt).
8. **`package.json`**: script `"test:ru-smoke": "playwright test -c playwright.ru-smoke.config.ts"`.
9. **`.env.example`**: the six variables, commented, with a note that the proxy must be HTTP.
10. **`.gitignore`**: `playwright-report-ru-smoke/`.
11. **`docs/ru-mobile-proxy-smoke.md`** (new): what the suite checks, how to fill `.env.local`,
    how to run one carrier then another, how to read the report (path, exit IP, hosts reached
    directly, upload and download times), the trial checklist (compare with a control site to
    rule out the proxy's own channel), and how to regenerate the voice wav.
12. **`CLAUDE.md`**: one line under Development Commands for `pnpm test:ru-smoke`.

Conventions: 2-space indent, named exports, `type` not `interface`, explicit return types,
selectors by existing `data-testid` only; no app code changes.

## Order

Worktree → env helper and host log → config → network tests → media upload → voice (wav
fixture first) → chat stream → package.json / .env.example / .gitignore → docs + CLAUDE.md
line → checks.

## Risks

- The proxy's own channel (Spain → provider entry server) may be cut by a filter and look like a
  site failure. Mitigation: the exit-IP check in the report and the doc's trial checklist.
- Without a proxy from Spain, direct requests may hit Vercel Bot Protection (429). The dry run
  only records the path.
- Media and voice bypass nginx by design today, so a failure there through the proxy is a real
  finding about the architecture, not a test bug; the report names the host that failed.
- Voice needs the flag on for the smoke account and a fake microphone; if the flag is off the
  test skips with a note instead of failing.
- Each run leaves about 4 `ready` blobs (~12.6 MB) per project permanently: the cron deletes
  only `pending` and `rejected` uploads. It also leaves one chat, a few rubles of spend and
  voice budget (a failed dictation may keep up to 180 s of the day). Mitigation: account tests
  with `--project desktop` only, a dedicated low-balance account, change its password after
  the trial; never share the HTML report or traces (session cookie, one-shot upload/voice
  tokens). A `setup` project signs in once and stores the session in a gitignored
  `.ru-smoke-auth/` with trace and screenshots off.
- Prod selectors may differ from `main` if prod is behind; the suite uses test ids already on
  `main`.

## Verification

- `pnpm check` (typecheck, Biome, unit tests, build) passes; `tests/ru-smoke/` is not picked
  up by Vitest or the main Playwright config.
- Dry run from here without a proxy: `pnpm test:ru-smoke network.test.ts --project desktop` against
  production; expect the path `vercel-direct` and the download to complete (or a recorded 429
  from Bot Protection).
- The config refuses bad env with a clear error (partial proxy vars, socks5 with a login).
- Account tests (upload, voice, stream) are run once without a proxy too, if the owner puts the
  smoke account's credentials in `.env.local` before the trial; otherwise they first run on the
  trial.
- The proxy run itself happens on the trial: the owner fills `.env.local`, I run the suite.

## Departures from the plan (after the trial runs on MTS and MegaFon)

- A failed sign-in does not fail the `setup` project: it writes `.ru-smoke-auth/sign-in-error.txt`,
  the network tests run anyway and the account tests fail with that text.
- The read-back from the public Blob host and the preview decode are measured, not asserted: a
  read that does not finish in 3 minutes adds a warning (MegaFon read 3 MB in 41 s). A finished
  read with a non-2xx status or a wrong byte count still fails.
- A bare `host:port` in `RU_PROXY_SERVER` is read as an HTTP proxy.
