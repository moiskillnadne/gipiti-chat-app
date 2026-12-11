---
status: done
---

# Public offer rewritten for pay-per-use and the API

## Goal

The offer at `/legal/offer` (edition of 26.11.2025) described the old product: token and
message limits, a subscription as the only paid thing, a refund "if less than 10% of the
limit was used", acceptance only by payment. The product is now pay-per-use with a money
balance, top-ups, bonuses and an API opened by personal keys. The API cannot be opened to
everyone without terms for keys (who pays for a leaked key, no resale, debt). Rewrite the
whole offer to match what the code does.

## Files

- `messages/ru.json`: `legal.offer` rewritten. Every clause is one string that starts with
  its number; `linkText` stays (footers and the purchase page use it).
- `app/(legal)/legal/offer/_lib/offer-sections.ts`: the order of sections and their parts.
- `app/(legal)/legal/offer/page.tsx`: renders the sections from that list instead of 200
  lines of hand-written markup.

## Facts the text relies on (checked in code)

- Usage is charged after the request, the subscription pool first, then the top-up pool
  (`splitCharge`); the subscription pool is reset to the new payment at renewal and zeroed
  after a cancelled period ends; top-ups and bonuses do not expire.
- Recurring payments through CloudPayments, cancellation keeps the paid period, a fully
  refunded subscription payment cancels the subscription (`refund.ts`).
- API: verified email, positive balance, 500 RUB paid by real card charges
  (`API_KEYS_MIN_PAID_MAJOR_UNITS`); the key is shown once; a password reset and "log out
  everywhere" revoke every key; a stream the client leaves is still charged; the reserved
  budget is charged when no cost is found; debt down to 1000 RUB only with a held
  subscription (`API_DEBT_LIMIT_MAJOR_UNITS`, `mayTakeApiDebt`).

## Decisions taken in the text that the owner should confirm

- Acceptance is registration or payment, whichever comes first (free bonuses are used
  before any payment).
- Refund: the unspent part of money paid (a top-up or the current subscription period) at
  any time, minus requests already made; bonuses never; within 10 days of the request
  (consumer law, articles 31 and 32 of the Consumer Protection Law, overrides a 14-day
  window).
- Liability cap: money paid in the 30 days before the claim, unless the law says otherwise.
- API: using it in one's own products, including for one's own customers, is allowed;
  selling or passing a key, or reselling access to the models as a service of its own, is
  not.
- Disputes: a consumer's court is set by the Consumer Protection Law, not the Executor's
  location (the old clause was void for consumers).
- A paid request that failed because of the Service is credited back on request.
- A subscription price change is announced at least 7 days before the next charge.

## Risks

- This is not a lawyer's text. The owner reads it before merging; a lawyer's review is
  worth it before opening the API to everyone.
- The edition date (11.12.2026, in force from 18.12.2026 under the 7-day rule) must be
  moved if the merge happens later.
- `lib/marketing/__tests__/subscription-price-copy.test.ts` scans every message for rouble
  amounts in sentences about a month: the offer quotes no plan price.

## Verification

`pnpm check`; the page rendered locally and read through.
