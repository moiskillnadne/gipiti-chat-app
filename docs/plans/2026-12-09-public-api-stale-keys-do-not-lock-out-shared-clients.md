---
date: 2026-12-09
status: done
branch: claude/mystifying-dewdney-4177d7
---

# Public API: stale keys from a shared client must not lock out its other users

## Goal

The public API counted every well-formed key that was `unknown`, `revoked` or
`expired` against the caller's IP; past 100 in 10 minutes the IP got 429 before
any lookup, valid keys included. A hosted client (Dictator, a Telegram bot;
Cursor's backend) sends many users' keys from one IP, so a few users with
stale keys would lock out every GIPITI user of that client. The budget exists
to bound lookups of unknown hashes, not to stop guessing (a key has ~238 bits).

Also: the `[public-api] request` log line had `apiKeyId: null, userId: null`
for refusals of a known key, because `onKeyKnown` ran only after success.

## Decision

- Only `unknown` (no row) spends the per-IP lookup budget
  (`countsAgainstLookupBudget`). Anyone can make up hashes, so those lookups
  are the unbounded ones. A revoked or expired key was a real key: its
  lookups are bounded by the keys that ever existed (creation is limited to
  10 an hour per account).
- Repeats of one dead key are answered by a per-instance memo instead of a
  per-key rate limiter (`dead-key-cache.ts`, 5000 hashes, oldest dropped).
  Revoked and expired are final states (nothing un-revokes, and
  `updateApiKeyOfUser` refuses an expired key), so the memo is always right,
  and it costs no Redis round trip on the hot path, where a limiter keyed by
  the key's hash would add one to every request. Only real rows enter it, so
  random hashes cannot fill it. It sits before the IP budget, so a known dead
  key needs no lookup and no limiter call.
- `authenticateApiKey` returns `apiKeyId` and `userId` with the known-key
  refusals (`revoked`, `expired`, `email_not_verified`, `disabled`);
  `authenticatePublicRequest` calls `onKeyKnown({ apiKeyId, userId })` for
  them and for every refusal after authentication, so the generation log
  names the key and the owner (also for `purchase_required` and the
  per-key / per-account 429s).
- The limiter functions are renamed to `checkPublicApiUnknownKeyIpLimit` /
  `recordPublicApiUnknownKeyAttempt`; the Redis prefix keeps its old name so
  counters carry over the deploy.

## Files

`server/modules/public-api/{authenticate-key,authenticate-request,dead-key-cache,handle-generation,handle-models}.ts`,
`server/http/rate-limit.ts`, their tests, CLAUDE.md ("Public API", step 1).

## Residual risk (not addressed)

A user of a hosted client can still make it send 100 made-up but well-formed
keys (the checksum is public CRC32) and lock that client's IP out for 10
minutes. Closing that needs a way to admit known-good keys from an IP over
its budget (for example a short-lived Redis marker of key hashes that
authenticated recently), at the cost of a Redis read on that path.

## Verification

`pnpm check`; `pnpm test:integration server/modules/public-api server/modules/api-keys`.
