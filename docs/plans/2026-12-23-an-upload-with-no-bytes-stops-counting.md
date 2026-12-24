---
date: 2026-12-23
status: done
branch: fix/upload-no-bytes-stops-counting
---

# An upload with no bytes stops counting toward the pending limit

## Context

`POST /api/v1/uploads` answers 429 `too_many_pending` while 20 uploads of the user are
`pending` and younger than the 45 minute completion window. A client cannot abandon a started
upload, so each upload whose `PUT` the store refused keeps counting. On 2026-12-23 around
09:19 UTC a user two minutes after sign-up attached 20 photos, the store refused many `PUT`s
with 403, `complete` answered 409, and `POST /uploads` then answered 429 22 times.

## Goal

An upload that is known to have no bytes stops counting toward the limit. Pathname reuse rules
do not change: the client token stays valid for 15 minutes and no blob is deleted early.

## Design

The client already calls `complete` after every answer of the store. So a `complete` that finds
no blob is the signal: the client is done sending and the bytes are not there.

- New nullable column `Upload.bytes_missing_at`, set by the first such `complete`.
- The row stays `pending`. A late `PUT` can still be completed (the client's retries after a
  2xx `PUT` rely on this), the pathname stays taken, the cron deletes the row and its blobs as
  before.
- `countPendingUploadsOfUser` skips rows with the column set.
- 502 (`store_unavailable`) does not set it: nothing is known about the blob.

Not chosen:

- A request field or an abandon endpoint: the same trust in the client, but open tabs and any
  other client would keep the problem until they send it.
- A new status or deleting the row: would change the `complete` and cron rules, and a late
  `PUT` could leave a blob nothing points at.

## Files

- `server/db/schema.ts`, `server/db/migrations/0063_upload_bytes_missing_at.sql`, journal
- `server/modules/uploads/queries/update-upload-outcome.ts`, `count-pending-uploads.ts`
- `server/modules/uploads/complete-upload.ts`, `upload-windows.ts` (comment)
- `server/api/v1/uploads/contract.ts` (descriptions only) and `openapi.snapshot.json`
- `client/shared/api/upload-file.ts` (comment), `CLAUDE.md`
- tests: `complete-upload.test.ts`, `upload-flow.integration.test.ts`

## Order of work

1. Column and migration.
2. Queries and service.
3. Contract text, `pnpm api:spec`.
4. Unit and integration tests, CLAUDE.md.
5. `pnpm check`, `pnpm test:integration` for the upload suite, review.

## Risks

- The limit no longer holds back a client that calls `complete` before it sends: it can start
  again and still use the old token. The start limiter (60 in 10 minutes) bounds that. It was
  never a storage bound: finished uploads do not count and are kept for good. The limiter fails
  open without Upstash, where the same was already true for finished uploads.
- The migration adds a nullable column (no rewrite), with `lock_timeout = '5s'`. It must run
  before the new code serves; `pnpm build` migrates first.

## Verification

- `pnpm check`
- `pnpm test:integration server/modules/uploads` against the local `gipiti_test`
