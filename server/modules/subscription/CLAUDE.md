# Subscription

Read `server/modules/billing/CLAUDE.md` (pools, renewal, cancel, debt) before changing anything here.
Webhooks that start and end a subscription: `server/webhooks/cloudpayments/CLAUDE.md`.

Resume (`resume-subscription.ts`) creates a recurrent only when the old one is known to be over and no matching one exists at the provider (active, never charged, same price, first charge within a day of ours), and sends `X-Request-ID`. When the provider does not tell, the resume fails and creates nothing; a create without an answer is logged as `resume: recurrent state unknown`.

- Everything that changes a user's subscription rows together with the pool takes `lockSubscriptionOfUser` first inside its transaction and queries only through it. Never call the provider while it is held.
- A user has one `active` row. A replaced plan with a recurrent waits as `past_due` until `closeSupersededSubscriptions` has stopped it at the provider; `getLatestSubscription` therefore prefers the `active` row over a later period end.
- `cancelAtPeriodEnd` is cleared only by `resumeSubscription`, by the reopening of a closed row and by a new row: a late or repeated `pay` must not undo a user's cancel.
