---
date: 2026-12-24
status: done
branch: fix/cancel-past-due-subscription
---

# Let a user cancel a past-due subscription

## Goal

A user whose renewal charge failed (`UserSubscription.status = 'past_due'`) sees the "Отменить подписку" button on `/subscription/manage`, but `DELETE /api/subscription` looks only for a row with `status = 'active'` and answers 404. On 2026-12-24 one user got 166 such answers in a day while CloudPayments kept retrying the card. The refusal is not logged with a user id, so it is hard to find.

After this change the user can cancel, the subscription really closes, the dialog tells the truth about dates, and every refusal is in the log.

## Rules

1. **Which rows.** All of the user's `active` and `past_due` rows. The main one is the `active` row; without one, the `past_due` row with the latest `currentPeriodEnd` (the one the page shows). None: 404 as today. The others matter because a `past_due` account may buy a new plan, and `pay` leaves the old row `past_due` with its recurrent alive.
2. **Provider.** Cancel every distinct recurrent of those rows in CloudPayments first (the main row's first); nothing changes locally until it is certain that none will charge again. If any one is not confirmed stopped, the answer is the matching 502, nothing is written, and the failed row and external id are logged. When all are stopped, the other `past_due` rows are set to `cancelled` (conditional on still being `past_due`, or `active` with the cancel flag, which our own Cancelled webhook may have written meanwhile) before the main row is written; they never touch the pool. CloudPayments ends a recurrent by itself after repeated failures, so a `past_due` row may point at a `Rejected` or `Expired` recurrent. The status read after the cancel call decides: `Cancelled`, `Rejected` and `Expired` all mean no more charges, also when the cancel call itself answered `Success: false`. Anything else is 502, as today. A thrown error is 502, as today.
3. **Local state of a `past_due` row.**
   - Paid period over: close it now (`status: 'cancelled'`, `cancelAtPeriodEnd`, `cancelledAt`, `updatedAt`), then `assignFreePlan` (empties the subscription pool, keeps the top-up pool). The close is one conditional `UPDATE` (still `past_due` or already flipped to `active` by our own `recurrent` Cancelled webhook, and period end still in the past), so a retry charge that went through at the same moment and extended the period is not thrown away.
   - Paid period still running, or the conditional close matched nothing: `status: 'active'` + `cancelAtPeriodEnd`, exactly what the `recurrent` Cancelled webhook writes. The `cleanup-cancelled` cron reads only `active` rows, so a row left `past_due` would never close.
   - A failed `assignFreePlan` after the close is logged and does not fail the request, as in the cron.
4. **An `active` row** behaves as before: `cancelAtPeriodEnd` + `cancelledAt`, closed by the cron.
5. **Dialog and strip.** When the state is `past_due` and the period is over, the texts say that the paid period has ended, that the remainder burns right away, and that a new subscription is how to come back. No promise of access until a past date and no "resume at any time".
6. **Response.** The 200 body carries `outcome: "closed" | "scheduled"` (additive). The dialog's last step follows it; `scheduled` for a page that showed an ended period (a retry charge went through meanwhile) has its own text without a date or amount.
7. **Out-of-order webhooks.** A `cancelled` row ignores `recurrent` PastDue and Rejected, as it already ignores Cancelled and Expired.
8. **Logs.** Prefix `[Subscription:Cancel]`. Every refusal (404, each 502, 500) logs the user id, the reason and, when known, the row id, its status and the provider's status; a success logs one line with the outcome and the provider statuses. Never the card token, the card mask or the feedback text.

## Files

- `app/(chat)/api/subscription/route.ts`: becomes thin (auth, body, feedback, mapping to responses).
- `server/modules/subscription/cancel-subscription.ts` (new): the rules above, a result union.
- `app/subscription/manage/page.tsx`, `_components/{manage-types.ts,cancel-stages.tsx,manage-footer-strip.tsx}`: `isPeriodOver` and the text variants.
- `app/subscription/_lib/cancel-texts.ts` (new), `_components/cancel-flow-dialog.tsx`: the outcome, the text keys and the `isPeriodOver` rule.
- `server/webhooks/cloudpayments/handlers/recurrent.ts`: a `cancelled` row stays closed.
- `messages/ru.json`: new strings.
- Tests: `app/(chat)/api/subscription/__tests__/cancel.test.ts`, an integration test in `server/modules/subscription/__integration__/`.

## Order of work

1. Service and route, unit tests.
2. Page, dialog and strings.
3. Integration test against real Postgres.
4. Review, `pnpm check`, `pnpm test:integration` for the new file.

## Risks

- **Our own webhook races us.** Cancelling triggers a `recurrent` Cancelled notification about a second later. It ignores a row that is already `cancelled`; if it comes first it writes `active` + `cancelAtPeriodEnd`, which the conditional close accepts.
- **A retry charge at the same moment.** Covered by the period-end condition; a later `pay` webhook revives the row by its external id, as it does today.
- **One active row per user** (`user_subscription_active_user_idx`). A `past_due` row is chosen only when there is no active one.

- **A delayed `pay`.** Accepted: a `pay` notification delayed until after the close revives the row as `active` without the cancel flag; a second cancel fixes it.

## Verification

- `pnpm check`
- the new integration test on the local `gipiti_test` database
