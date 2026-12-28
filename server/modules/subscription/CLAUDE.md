# Subscription

Read `server/modules/billing/CLAUDE.md` (pools, renewal, cancel, debt) before changing anything here.
Webhooks that start and end a subscription: `server/webhooks/cloudpayments/CLAUDE.md`.

Resume (`resume-subscription.ts`) creates a recurrent only when the old one is known to be over and no matching one exists at the provider (active, never charged, same price, first charge within a day of ours), and sends `X-Request-ID`. When the provider does not tell, the resume fails and creates nothing; a create without an answer is logged as `resume: recurrent state unknown`.
