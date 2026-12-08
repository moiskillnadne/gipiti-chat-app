---
status: done
---

# Mint voice tokens with a dedicated gateway API key

## Goal

Live dictation works in production: `POST /api/v1/voice-sessions` mints the transcription token.

## Cause

`mintSttToken` used the default `gateway` of `ai-v7`, which authenticates with the Vercel OIDC token in production (there is no `AI_GATEWAY_API_KEY`). The gateway refuses to mint client secrets for OIDC: `Client secrets can only be minted with a Gateway API key`. Locally `.env.local` has the key, so dev worked.

## Changes

- `server/integrations/gateway-stt/mint-token.ts`: builds `createGateway({ apiKey })` from `ai-v7`; `resolveSttApiKey()` reads `AI_GATEWAY_STT_API_KEY`, then `AI_GATEWAY_API_KEY`, at call time. With neither, it logs one line, does not call the gateway and returns `not_configured`. Chat (AI SDK 6, OIDC) is untouched.
- `server/modules/voice/start-voice-session.ts`: `not_configured` deletes the reservation like a failed mint and answers `voice_unavailable` (403); a plain failure stays 502.
- `components/composer/voice/voice-run-executor.ts`: a start is retried only after a lost connection (`TypeError`), no longer after a 502, so a gateway refusal does not burn a rate-limit slot.
- `server/api/v1/voice-sessions/contract.ts` description and `openapi.snapshot.json`, `.env.example`, `CLAUDE.md`.
- Tests: `mint-token.test.ts`, `start-voice-session.test.ts`.

## Verification

`pnpm check:fast`, `pnpm check`. After merging:

1. Set `AI_GATEWAY_STT_API_KEY` in Vercel for Production and Preview.
2. Redeploy: env vars apply only to deployments made after they are set.
3. Then test with the flag on and check the logs of `POST /api/v1/voice-sessions`.
