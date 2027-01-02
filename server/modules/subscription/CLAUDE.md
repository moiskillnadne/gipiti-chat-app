# Subscription

Read `server/modules/billing/CLAUDE.md` (pools, renewal, cancel, debt) before changing anything here.
Webhooks that start and end a subscription: `server/webhooks/cloudpayments/CLAUDE.md`.

Resume (`resume-subscription.ts`) creates a recurrent only when the old one is known to be over and no matching one exists at the provider (active, never charged, same price, first charge within a day of ours), and sends `X-Request-ID`. When the provider does not tell, the resume fails and creates nothing; a create without an answer is logged as `resume: recurrent state unknown`.

- Everything that changes a user's subscription rows together with the pool takes `lockSubscriptionOfUser` first inside its transaction and queries only through it. Never call the provider while it is held.
- A user has one `active` row. A replaced plan with a recurrent waits as `past_due` until `closeSupersededSubscriptions` has stopped it at the provider; `getLatestSubscription` therefore prefers the `active` row over a later period end.
- `cancelAtPeriodEnd` is cleared only by `resumeSubscription`, by the reopening of a closed row and by a new row: a late or repeated `pay` must not undo a user's cancel.

## Retention discount (`discount/`)

The offer is behind `isRetentionDiscountEnabled`, which hides the offer and refuses a new acceptance, nothing else. `get-subscription-summary.ts` carries the discount that still has charges ahead (`pending` or `active`; none for `restoring`, `finished` or an ended subscription) and gives a null next amount while it is `pending`. Its dates (`readDiscountSchedule`) count from the next billing date, or the period end once cancelled, and end a short month on its last day, which `billing-periods` does not do (it sets paid periods).

The next 3 charges of a subscription at 70% of the catalog price (floored to a whole rouble), one `SubscriptionDiscount` row per account. The pool always gets the catalog price (see "Payments" for what the charges write). Status: `pending` (accepted, the provider has not confirmed), `active`, `restoring` (no charges left, the amount is going back), `finished`.

- **`changeRecurrentAmount` is the only caller of `updateSubscription`.** The provider brings a cancelled or ended recurrent back on any `update`, so it reads our row and the recurrent first, sends the amount with a `CustomerReceipt` for it (never `StartDate` or interval), and looks at our row again afterwards, stopping the recurrent if the row no longer wants it. `cancel-subscription.ts` therefore reads the recurrent once more after its write when there is a discount row (`ensure-recurrent-stopped.ts`).
- Every write of a discount row, and the read that decides it, is under `lockSubscriptionOfUser` (`under-user-lock.ts` outside a charge), conditional on what was read, with no provider call inside.
- `pending` with no answer is never read as success or failure. A row is deleted (the right is not spent) only when it is certain nothing was applied: the first attempt refused or never sent and no other since (`updatedAt`), or in the cron, no charge used yet and the recurrent ended or refusing while showing the catalog amount. A cancelled subscription keeps a `pending` discount for its resume.
- A resume takes the discounted price while a `pending` or `active` discount has charges left, and recognises a recurrent of an unanswered create by either price (`resume-discount.ts`).
- The price returns only through the hourly cron `subscription-discounts` (`reconcile-discounts.ts`), and `finished` is written only after a plain read shows the catalog amount, so never in the run that sent it.
- The cron also stops an account's charging recurrents that no `active` or `past_due` row holds (`stop-stray-recurrents.ts`), but only ones we recorded (a row, a payment intent, a renewal). One we never recorded, or charged within the last hour, is only alerted about: its `pay` may still be on the way.
- The cron's run is long, so each row and each stop is decided on a fresh read under the lock. A resume claims the discount row before its create (`bumpAttempt`), and brings the price back if the row is gone anyway.
