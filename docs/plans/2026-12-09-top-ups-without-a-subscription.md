---
date: 2026-12-09
status: done
---

# Top-ups without a subscription

## Goal

An account with no subscription (state `none`) may top up its balance, subject to the
remaining checks: the `isTopupEnabled` flag, a RUB balance and the amount bounds. The
CloudPayments webhooks already credit a top-up without looking at the subscription, so
they do not change.

This is PR A of the larger plan
`2026-12-09-api-keys-for-accounts-that-paid-500-top-ups-withou.md`, which PR B commits.

## Files that change

- `server/modules/payments/check-intent-eligibility.ts`: no `subscription_required`
  refusal, no subscription read; `IntentEligibility` loses that member.
- `server/api/v1/payment-intents/{router,contract}.ts`, `_schemas/{me,billing,payment-intent}.ts`
  and `openapi.snapshot.json` (`pnpm api:spec`).
- `app/api/topup/create-intent/route.ts` (legacy): its own subscription check is gone.
- `app/subscription/`: `FreeSideCard` shows the top-up button; `page.tsx` evaluates the flag
  once and passes `canTopUp` to the card, the header and the status banner;
  `TopUpButton` gets `isFullWidth`.
- `messages/ru.json`: free-state copy, with and without a top-up.
- Tests: eligibility, create-intent and HTTP unit tests, the characterization test for
  the legacy route (changes on purpose, label `characterization-change`), e2e in
  `billing-pages.test.ts`.
- `CLAUDE.md`.

## Order of work

1. Server rule and contract text, then `pnpm api:spec`.
2. Legacy route.
3. UI and copy.
4. Tests and `CLAUDE.md`.

## Risks

- The characterization test "answers 403 for a user who never subscribed" now pins the
  opposite behaviour.
- Copy must not promise a top-up that the flag hides: the flag is fail-closed and
  allowlisted, so most free users see no button.

## Verification

`pnpm check`; `pnpm check:characterization-diff` after committing (it sees only commits);
`tests/e2e/billing-pages.test.ts` locally (`--workers=2`); in the browser pane, a local
account with no subscription sees the top-up button on `/subscription` and
`POST /api/v1/payment-intents {kind: "topup"}` answers 201.

## Departures from the larger plan

- Free-state copy depends on `canTopUp` (flag and `topup` not null), with separate
  `_no_topup` texts.
- e2e tests were added.
- `subscription_required` stays in the 403 reason list of the schema and in the client's
  error mapping, for old clients; it is no longer produced.

## Open questions for the owner

- The image watermark: `server/modules/subscription/is-free-user.ts` still treats a
  top-up-only payer as free.
- The legacy `POST /api/topup/create-intent` has no per-user intent cap; until now the
  subscription rule limited it.
- A top-up-only payer has no card-payment list, because `/subscription/manage` redirects
  them.
