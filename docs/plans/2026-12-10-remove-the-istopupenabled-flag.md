---
status: done
branch: chore/remove-topup-flag
---

# Remove the isTopupEnabled flag

## Goal

Top-ups are for everyone now (the owner, 2026-12-10): no Vercel flag gates them any more.
A top-up stays possible only for a RUB balance, inside `getTopupBounds`, as today.

## What changes

- `server/flags.ts`: delete `isTopupEnabled` (keep `identifyUser`, other flags use it);
  `app/.well-known/vercel/flags/route.ts`: drop it from the list.
- Server: `check-intent-eligibility.ts` and `create-payment-intent.ts` lose the
  `isTopupEnabled` input and its branch; `topup_unavailable` stays for a balance not in RUB.
  `server/api/v1/payment-intents/router.ts` stops evaluating the flag. The legacy
  `app/api/topup/create-intent/route.ts` drops its flag check (its non-RUB check stays).
- `GET /me`: `features.topup` stays in the contract (removing a field is breaking) and becomes
  `topup !== null`, i.e. the balance is in RUB. `load-me.ts` and `_mappers/me.ts` stop reading
  the flag; the field descriptions in `_schemas/me.ts` and the payment-intents contract are
  updated; `pnpm api:spec`.
- Web: `app/subscription/page.tsx`, `_components/plan-card.tsx`, `_lib/load-api-card-data.ts`,
  `app/api-keys/_lib/load-api-keys-page-data.ts`: "can top up" is `me.topup !== null`.
- Tests: the `vi.mock("@/server/flags")` stubs drop `isTopupEnabled`; tests of "flag off"
  go away; `tests/characterization/payment-intents.test.ts` changes on purpose (the legacy
  route no longer reads the flag), so the PR carries `characterization-change`; e2e
  (`billing-pages.test.ts`, `payments.test.ts`) stop setting the override cookie for this flag;
  `.github/workflows/playwright.yml` comment; `tests/architecture/boundaries.test.ts` sample.
- CLAUDE.md: the payment-intents and billing-screens paragraphs.

## Order

One commit: flag and server, contract and spec, web, tests, docs. `pnpm check`,
`pnpm test:integration` for `server/modules/payments` and `server/api/v1/me`.

## Risks

- Anyone whose balance is in RUB can top up immediately after deploy. That is the intent.
- The flag must be deleted in the Vercel dashboard after the deploy, or it lingers unused.

## Verification

`pnpm check`, the integration tests above, `pnpm check:characterization-diff` shows only the
intended test change, `oasdiff` in CI (descriptions only).
