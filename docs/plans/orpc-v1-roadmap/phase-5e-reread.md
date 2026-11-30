# Re-reading of plan section 5e (E2 to E5, P15 to P19) against the code

Written on 2026-11-28 by a read-only agent, before step E2 of the Phase 5 plan (`docs/plans/2026-11-28-phase-5-resource-endpoints-on-api-v1-and-the-first.md`), as that plan asks: "Before E2 starts, this section is read again against the code as it then stands, and any departure is brought to the owner." Nothing in 5e is built yet. The five decisions at the end are the owner's and are still open.

**What has changed since it was written (2026-11-30):**

- Every other sub-phase has landed on `main` except B4, the web switch for projects and uploads (#335, open): the billing reads (#329), the web switches for prompts (#323), chats (#331) and billing (#332), and the uploads endpoints (#334). So finding 34 no longer holds: E4 and E5 would not be the first web switches.
- Migration `0050` was taken by uploads (#334), so finding 1 is settled the plan's way: the idempotency key is migration `0051`.
- `server/db/connection.ts` is unchanged: finding 21 (pool of 10, no lock or idle-in-transaction timeout) still stands. The uploads work ran into the same constraint and ended with no transaction held across an outside call and one conditional final `UPDATE` (#334). That supports the conditional-update half of decision 1's second option; an advisory lock held across provider calls would still hold a connection for as long as they take.
- Paths and line numbers below are those of 2026-11-28 and may have drifted.

One slip the agent disclosed: it ran a single `grep POSTGRES_URL .env.example` with the values stripped in the same command; it showed two key names only and nothing from it is used below.

---
## A. Wrong or stale in the plan

1. **Migration number.** Plan (P15, E2): `0051_payment_intent_idempotency_key.sql`. Code: the last file is `server/db/migrations/0049_legacy_hit.sql`, journal idx 49, `when` 1795370458193; `0050_uploads` does not exist. Correction: the next free number is 0050. If E2 lands before B3 it takes 0050, B3 becomes 0051, and the "After the PRs" numbering (0049 to 0051, account deletion 0052) shifts. The migration is hand-written with a journal entry and `meta/0050_snapshot.json`, as 0049 was.

2. **Paths.** Plan cites `lib/subscription/resume-subscription.ts`, `handlers/pay.ts`, `handlers/cancel.ts`. Code: `server/modules/subscription/resume-subscription.ts`, `server/webhooks/cloudpayments/handlers/*`. E1 is done (#328). P3 lists `lib/subscription/subscription-state.ts` as staying in `lib/`; it is now `server/modules/subscription/subscription-state.ts`. Text fix only.

3. **"`expired` is computed, nothing is written" and the E2 test "an expired intent stays `pending` in the table".** Code: the legacy status route already computes it without writing (`app/api/payment/status/route.ts:82-98`), and the hourly cron writes `expired` (`app/api/cron/cleanup-payment-intents/route.ts:23-36`, `vercel.json` at :15). Correction: the test is "GET does not write"; the row stays `pending` only until the next cron run. v1 must treat stored and computed `expired` alike. The cron needs no change.

4. **P19 and the risk row "10-second timeouts".** Code: resume makes up to three provider calls (`getSubscription`, the new `find`, `createSubscription`; `resume-subscription.ts:87,131`), so 30 s under the lock. Cancel makes two (`app/(chat)/api/subscription/route.ts:109,120`), so 20 s. The webhook function has `maxDuration = 25` (`app/api/webhooks/cloudpayments/route.ts:20`). See finding 20.

5. **Cancel body `{ feedback? }`.** Code: the web cancel sends no body (`app/subscription/manage/_components/cancel-flow-dialog.tsx:69`) and posts the survey separately (:88). The legacy cancel's feedback shape (`reasons: string[]`, `route.ts:15-18`) differs from the feedback endpoint's (`reason` single, `cancellation-feedback/route.ts:13-32`). Decision: drop `feedback` from `POST /me/subscription/cancel` (no caller, one less frozen shape), or define its shape.

6. **E5 file list is incomplete.** Plan: `use-payment.ts`, `top-up-dialog.tsx`, delete the price functions in `payment-utils.ts`. Code:
   - `formatPrice`/`getPriceParts` are imported by `app/(auth)/manage-subscription/manage-subscription-page-client.tsx:14` for the plan card.
   - That page picks the plan from the session JWT's `isTester` (:52,59), which can be stale.
   - `PlanType` is a closed union (`hooks/payment-reducer.ts:3`).
   - `page.tsx` is only an auth gate.
   - Redirect recovery stores `sessionId` in localStorage and in `?sessionId=` (`payment-utils.ts:82-107`).
   
   Correction: E5 also touches the page and the reducer, and the price comes from `GET /plans` (through the server caller in `page.tsx`). `lib/subscription/subscription-tiers.ts` can move only after that; seven server files import its `BillingPeriod` type.

7. **E3 "timeouts and `X-Request-ID` on the CloudPayments client".** Code: `cloudPaymentsRequest` (`server/integrations/cloudpayments/cloudpayments.ts:19-37`) is shared with the refund webhook's cancel (`handlers/refund.ts:185`). E3 therefore changes a webhook path the plan says it does not touch. Say so in the plan.

8. **The E3 "adopt before create" relies on `findSubscriptions`.** Code: it exists (`cloudpayments.ts:72-79`) and has no caller anywhere, so it has never run.

9. **P22 payment-status limit.** Code: 120 per minute, sliding, fail-open (`server/http/rate-limit.ts:95-100,463-471`). The subscription poll runs every 500 ms (`use-payment.ts:159`), which is exactly 120 per minute for one tab before the mount check. Keyed by user, two tabs or devices share the bucket. Decision: a slower poll in E5 (the top-up poll already uses 2 s) or a higher limit.

10. **Error table omissions against house patterns.**
    - Every state-changing v1 contract declares `forbiddenError` for cookie callers (`cross_site_request`, `server/api/_kit/middleware.ts:55-63`). The plan's cancel, resume and feedback rows omit it, and the payment-intents 403 reason list must include it (compare `_schemas/quiz.ts:9-12`).
    - `UPSTREAM_ERROR` has no fragment in `_kit/common-errors.ts`, and an undeclared 5xx is flattened to 500 (`_kit/errors.ts:74-78`). It must be declared (502).
    - The plain `BAD_REQUEST` on the feedback row should not be declared (house rule).

Fine as they stand: P16 (no reuse; the cited branch is `handlers/pay.ts:478-483`), P20, the single active row P19 locks (unique partial index `user_subscription_active_user_idx`, `server/db/schema.ts:470-472`), resume 409 in place of the legacy 410 (E4 must read the code, not `res.status === 410`, `resume-dialog.tsx:80`), and `data` being all the webhook reads (finding 16).

---

## B. Underspecified

### `POST /payment-intents`

11. **The header.**
    - Format and length of `Idempotency-Key` and the column type are not given.
    - A missing key: the plan wants `BAD_REQUEST/idempotency_key_required`. A required header in the schema gives a plain validation 400 with no reason (house rule), and input is validated before auth, so `caller-access-http.test.ts` needs a valid header in its table. A reasoned 400 needs an optional header checked in the handler.
    - The only `inputStructure: "detailed"` precedent is for a query (`server/api/v1/chats/contract.ts:74`).

12. **Body.**
    - `planCode`: legacy max is 64 (`lib/validation/subscription-intent.ts:3`).
    - `amountMinor`: `GET /me` already promises "a whole number of major units" (`server/api/v1/_schemas/me.ts:30`), so a non-multiple of 100 is `invalid_amount`. Bounds are per user (tester minimum, `server/modules/billing/topup-bounds.ts:20`), so that check lives in the handler. Should the error carry `data.min/max`?
    - `invalid_plan` covers three legacy 400s: unknown code, inactive, no RUB price (`app/api/payment/create-intent/route.ts:48-52,68-73`).
    - `topup_unavailable` must say whether it also covers a non-RUB balance (legacy 400, `app/api/topup/create-intent/route.ts:77-82`).
    - `subscription_required` is `state === "none"` on the latest row (:62-73).
    - The order of the checks is not stated; the quiz contract states its order.

13. **Idempotency semantics. None of this is in the plan.**
    - "Same body": compare against the row (`kind`, plus `subscriptionId` or `amount`), or a stored request hash?
    - Replay answer: 201 or 200? The `cloudpayments` object is not stored, so it is rebuilt from the row plus the user's current email.
    - Lifetime: the roadmap says 30 minutes (`docs/plans/2026-11-15-orpc-v1-roadmap.md:294`). P15's unique index makes the key live as long as the row: forever when paid, 30 days otherwise (cron :56-79).
    - `idempotency_key_spent` is undefined. Candidate: the key's intent is no longer payable (not `pending`, or past `expiresAt`). For a subscription this matters, because nothing ties a charge to its intent (`handlers/check.ts:141-183`), so a replay must never hand back the payload of a succeeded or expired subscription intent.
    - Whether a replay runs before the eligibility checks and the limit, and whether it counts toward the limit.
    - A catalogue price that changed between the call and its replay: the old amount is declined at check (`check.ts:176-181`).

14. **The 20-per-hour limit.**
    - "Rolling" over `created_at`: no `(user_id, created_at)` index exists (`schema.ts:524-532`).
    - What counts? Legacy-created rows; rows the pay webhook inserts as `cp_txn_*` for renewals (`handlers/pay.ts:392-407`, one a day for `tester_paid`); both kinds together or each?
    - "Inside the insert transaction" alone does not hold the limit: concurrent requests with different keys each read 19. It needs the per-user advisory lock pattern (`server/modules/projects/queries/lock-projects-of-user.ts:23-25`).
    - Does the 429 carry `retryAfterSeconds`, as the auth endpoints do (`server/api/v1/auth/password/router.ts:59-61`)?

15. **Response fields.**
    - `id`: the row uuid or `session_id`? The webhook finds intents by `session_id` (`handlers/utils.ts:18-35`), and the column is NOT NULL and unique, so v1 must still generate one.
    - `amount` is Money in minor units, while `cloudpayments.amount` is a major-unit number (999). This must be written down.
    - `planCode` null for a top-up; `expiresAt` 30 minutes; `status` and `kind` open enums (`processing` is in the enum and never written).
    - `provider`: constant? Is `cloudpayments` nullable for a later provider?

16. **`cloudpayments`, field by field.** Sources today: `use-payment.ts:349-373`, `top-up-dialog.tsx:242-257`, `lib/payments/cloudpayments-widget.ts`.

    | Field | Today | Open point |
    |---|---|---|
    | `publicId` | `NEXT_PUBLIC_CLOUDPAYMENTS_PUBLIC_ID` in the browser | The server would use `CLOUDPAYMENTS_PUBLIC_ID` (`cloudpayments-config.ts:23`), a different variable; the switch changes which one picks the terminal |
    | `accountId`, `email` | Session JWT | Server reads the DB; the email also goes inside the receipt |
    | `description` | Subscription: seed `displayName`. Top-up: i18n `auth.subscription.balance.topup.title` ("Пополнить баланс") | Server source for the top-up text (`getTranslations` is usable in a router, `server/api/v1/models/router.ts:28`); catalogue `displayName` is nullable |
    | `amount`, `currency` | Major units, "RUB" | See 15 |
    | `data.sessionId` | Both kinds | Kept |
    | `data.planName` | Subscription only | Kept |
    | `data.kind: "topup"` | Top-up only; a subscription sends no `kind` | Kept |
    | `data.CloudPayments.CustomerReceipt` | Both (`vat: 20`, `taxationSystem: 0`, `method: 4`, `object: 4`) | Moves verbatim |
    | `data.CloudPayments.recurrent` | Subscription: `{ interval, period, customerReceipt }` | The client mapping lacks weekly (`payment-utils.ts:60-77`); the server one has it (`resume-subscription.ts:37-51`); use the server one |
    | `skin: "classic"` | Sent | Not in P17 |
    | `jsonData.returnUrl` | Subscription only | Not in P17, and not a documented widget parameter (`cloudpayments-documentation.en.md:126-137`); drop or define |
    | Scheme `"charge"` | Chosen by the client | Not in P17 |
    | Widget constructor options | `createWidgetOptions`: language, which pay methods are shown | Not in P17; a WebView client would have to hard-code them |

    What the handlers read back from `Data`: check, pay and fail read `sessionId`, `kind`, `planName` (`check.ts:51-66`, `pay.ts:69-92`, `fail.ts:20-32`); recurrent and cancel read nothing; refund matches by transaction id. P17's claim holds.

    Decision: is `data` typed in the contract (frozen once the web calls it) or an opaque object "passed unchanged"?

### `GET /payment-intents/{intentId}`

17. - `hasActivity` equals `status !== "pending"`: `externalTransactionId` is only set together with `succeeded` (`server/modules/billing/balance.ts:354-357`, `pay.ts:383`). Its one use is `use-payment.ts:242`. Drop it?
    - `failureReason` is free text today: the provider's `Reason (code: N)` (`fail.ts:38`) and an internal "Amount mismatch…" string (`pay.ts:509`). Expose, turn into a code, or drop?
    - `subscription` and `balance`: which schemas (`subscriptionSchema`, `balanceSchema`) and when non-null? Legacy sends them only on `succeeded` (`status/route.ts:107-158`).
    - `failed` and `expired` are not final for a top-up: a late pay still credits (`balance.ts:359-364`, `app/subscription/_components/top-up-poll-outcome.ts:43-47`). The description must say so.
    - Legacy `sessionId` values cannot be polled here; the plan accepts that.

### Cancel, resume, feedback

18. **Cancel.**
    - "Active" means `status = 'active'` only. A `past_due` subscription is 404 today (`route.ts:77-93`) while `GET /me/subscription` shows `state: past_due`. Keep that, or allow cancelling?
    - "A repeat makes no CloudPayments call" is keyed on `cancelAtPeriodEnd`; see 22.
    - "Nothing changed" is false when the provider's cancel succeeded and the confirming `get` then failed or timed out (`route.ts:120-143`). Decide whether `Success: true` on cancel is enough.
    - A row with no external id only flips flags (:107).
    - Response `{ subscription }`: presumably `subscriptionSchema`.

19. **Resume and feedback.**
    - `outcome`: today `resumed | already_active | flags_cleared | expired | cp_failed` (`resume-subscription.ts:17-31`); legacy collapses these to a boolean. Which values does v1 expose, and is adoption its own value?
    - `subscription_expired` also covers "no active row at all" (never subscribed, or `past_due`; :70-74). Should that be `NOT_FOUND/no_active_subscription`, like cancel?
    - `cp_failed` includes missing email, catalogue or price with no provider call (:114-120); it would be reported as `UPSTREAM_ERROR`.
    - Adoption rule: which provider subscription qualifies (Active, amount, interval, start date near the period end)? What if several qualify? What if `find` fails? Today a failed `get` falls through to create (:92-94); with timeouts added, that path creates duplicates. It must refuse.
    - `X-Request-ID`: which calls, and how derived (see 23).
    - Feedback: each call inserts a row (`server/modules/subscription/queries/save-cancellation-feedback.ts:23`); no dedupe, no limit. `no_subscription` means no row of any status.

---

## C. Risks the plan does not name

20. **The row lock stalls webhooks past their own limit.**
    - pay, recurrent, cancel and fail all `UPDATE` the subscription row (`pay.ts:249`, `recurrent.ts:85`, `cancel.ts:38`, `fail.ts:73`) and would wait up to 20 to 30 s.
    - The webhook function is cut at 25 s; a code comment says the provider waits 30 s (`app/api/webhooks/cloudpayments/route.ts:18-20`), which the repo's provider docs do not confirm.
    - A pay webhook is not safe to retry after a partial run: it takes the period start from an already advanced `currentPeriodEnd` (`pay.ts:232-235`), and its "already succeeded" guard reads the intent, which is written last (:410-431). A cut-off renewal plus a retry can extend the period twice.
    - Alternative: a per-user advisory lock (house pattern) serialises our own calls without blocking webhooks, with a conditional final `UPDATE`.

21. **Pool.**
    - `postgres(process.env.POSTGRES_URL!)` with no options (`server/db/connection.ts:16`): 10 connections per instance by postgres.js default, unless the URL carries options. No `lock_timeout`, no idle-in-transaction timeout.
    - Inside the locked transaction every read must use `tx` (GIPITI-228). `getActiveStatusSubscription` and `priceForCurrency` (`server/modules/billing/subscriptions.ts:53,31`), `getUserById`, `saveCancellationFeedback` and `getSubscriptionSummary` take no executor today.
    - The v1 function has `maxDuration = 60` (`app/api/v1/[[...rest]]/route.ts:10`). A transaction left open by a killed function holds the lock until the connection dies.

22. **Cancel, then resume, then a late notification.**
    - The recurrent handler falls back to "any row of this account" when the external id is unknown (`recurrent.ts:24-30`, no order, no status filter). A `Cancelled` notification for the old id that arrives after resume replaced the id sets `cancelAtPeriodEnd` on the resumed row. The plan's "Found" item 3 names only `cancel.ts`.
    - Combined with "a repeat cancel makes no CloudPayments call", that user cannot stop the new provider subscription through the API, and it charges at the period end.

23. **`X-Request-ID` derivation.** The provider stores the result for one hour and returns the identical response (`cloudpayments-documentation.en.md:509`). A random id per call protects nothing. A deterministic id without the cancellation in it (for example row id plus period end) makes cancel, resume, cancel, resume within an hour return the first, now cancelled, subscription as a success.

24. **Nothing refuses a subscription intent for a user who already has one.**
    - No check in `app/api/payment/create-intent/route.ts` or on the page.
    - The pay webhook then marks the old row cancelled locally and does not cancel the old provider subscription (`pay.ts:279-292`), so two recurring charges run.
    - v1 opens this to a second client. Decision: `CONFLICT/already_subscribed`, and for which states (active, cancelled with access left, past_due)?

25. **Legacy and v1 disagree while both are live.**
    - The limit and the key exist only on v1; the legacy create routes stay unlimited.
    - Only legacy resume gains adoption. Legacy cancel takes no lock and calls the provider on every repeat, so a legacy cancel racing a v1 resume is unserialised unless it calls the same service.
    - `publicId` comes from two different variables (16).
    - Status codes differ (410 against 409).
    - A legacy tab charging a stale client price is declined at check (`check.ts:176-181`); safe.

26. **Intent creation against the webhook.**
    - Top-ups are safe: check refuses a non-pending or expired intent (`check.ts:202-214`), and the credit is claimed once (`balance.ts:351-371`).
    - Subscriptions are not tied to the intent at all, so the replay rule in 13 is the only guard.
    - After a declined top-up the fail webhook marks the intent `failed` (`fail.ts:34-46`), and the widget's own "repeat payment" is then refused at check. Existing behaviour; it is what makes "a fresh key per click" necessary.

27. **`cleanup-cancelled` cron.** It selects, then updates by id with no re-check (`app/api/cron/cleanup-cancelled/route.ts`). Queued behind the resume lock, it flips a just-resumed row to `cancelled` and assigns the free plan. The window is a resume within the lock's duration of the period end. Decision: refuse resume in the last N minutes, or make the cron's update conditional.

28. **Provider behaviour assumed, not shown.**
    - `find` has never been called from this code.
    - The answer to cancelling an already cancelled id is unknown; legacy treats `Success: false` as 502 (`route.ts:113-118`).
    - `get` is assumed to show `Cancelled` immediately after cancel.
    - Whether the cancel call returns before the provider delivers its notification is unknown. If it waits, the row lock and the webhook block each other until a timeout.
    - Test terminals allow 5 concurrent API requests and then answer 429 (docs :487), which the client throws on (`cloudpayments.ts:32`).
    - The provider's own API timeout is 5 minutes (docs :486), so our 10 s abort leaves the outcome unknown.

29. **Tester plans.**
    - `tester_paid` is 5 RUB daily (`lib/subscription/subscription-tiers.ts:27-34`), so its renewal rows land in the P18 window every day (14).
    - The tester minimum is read at create and again at check (`check.ts:226-228`); a flag removed in between declines at check.
    - `GET /plans` hides tester plans from non-testers (`server/api/v1/plans/router.ts:26-28`), while `FORBIDDEN/plan_not_available` confirms the code exists. Consider answering `invalid_plan`.
    - A tester row without a card token resumes by flags only (`resume-subscription.ts:97-100`).

30. **New "found" items for the plan's list.**
    - Resume creates the provider subscription without a receipt (`resume-subscription.ts:131-142`), unlike the widget (`use-payment.ts:364-367`).
    - The receipt hard-codes `vat: 20` (`lib/payments/cloudpayments-widget.ts:62`). I believe the base rate changed in 2026, but have not verified it; confirm with whoever keeps the books before the builder moves server-side.

---

## D. Order and PR split

31. **E2** stands as one PR and depends on nothing unmerged except the decisions in 11 to 17 and 24. It needs migration 0050 (see 1). D2 should merge first, because the web's top-up bounds come from `GET /me`.

32. **E3 should be split.** As written it mixes a behaviour change on live money routes with endpoints nobody calls.
    - E3a [owner]: client timeouts and request id, cancel and resume as services under the chosen lock, adoption, and both legacy routes calling those services (closes the second item of 25).
    - E3b: the three v1 endpoints over them.

33. **Provider probe before E3, not at E5.** The plan checks the `find`, repeated-cancel and `X-Request-ID` assumptions "on the E5 preview", after E3 has shipped code built on them. A scripted probe against the test terminal belongs before E3's design is fixed, as the Blob spike sits before B3. It should cover find after create, a second cancel, a replayed request id, and whether cancel waits for its notification. It calls the provider, so it needs the owner's go-ahead.

34. **E4 and E5 would be the first web switches on main**, on money, against P1's intent to pilot on prompts. They need C3 merged first. E4 needs E3; E5 needs E2 and the page changes in 6.

35. **What a preview test-mode run can and cannot prove.**
    - Prerequisites I could not check from the repo: test-terminal keys in the preview environment for both the server and the `NEXT_PUBLIC_` variable; the test terminal's notification URLs pointing at that preview and getting past Vercel's deployment protection; a tester account on the preview's database branch.
    - Can prove: check and pay accept the server-built `data` and receipt; the top-up credit and subscription activation; polling by intent id; cancel reaching `Cancelled`; resume creating or adopting; the reconciliation query. Its join keys are `Transaction.referenceId = PaymentIntent.id` for top-ups (`balance.ts:401-402`) and `Transaction.referenceId = externalTransactionId` for purchases (`pay.ts:331`). A swallowed pool-reset failure (`pay.ts:337-343`) is what it would catch.
    - Cannot prove: a renewal or a resumed subscription's first charge (at least 24 h, even on the daily tester plan); late or out-of-order notifications; real concurrency (the 5-request cap); behaviour past the one-hour idempotency window; fiscal receipts; the production terminal's notification settings; old tabs; pool behaviour.

---

## The five decisions that matter most, in order

1. **How cancel and resume are serialised.** A row lock across provider calls (blocks webhooks, 20 to 30 s against their 25 s limit, finding 20) or a per-user advisory lock with a conditional final update; and the total time budget.
2. **Resume adoption and the provider probe.** The adoption rule, what happens when `find` fails, how `X-Request-ID` is derived (19, 23), and running the probe before E3 (33).
3. **Idempotency and the limit.** Key lifetime, what `spent` means, the replay answer, what counts toward 20 per hour, and that legacy routes stay outside both (13, 14, 25).
4. **Whether a second subscription purchase is refused**, and for which states (24); with it, cancelling a `past_due` subscription (18).
5. **The frozen shapes.** `cloudpayments` (opaque `data`, `skin`, widget options, scheme, `returnUrl`, amount unit, `publicId` source), `id` as uuid, dropping `hasActivity`, free-text `failureReason`, and cancel's `feedback` (5, 15 to 17).

### Critical Files for Implementation
- server/modules/subscription/resume-subscription.ts
- server/webhooks/cloudpayments/handlers/pay.ts
- server/webhooks/cloudpayments/handlers/recurrent.ts
- app/(auth)/manage-subscription/hooks/use-payment.ts
- server/integrations/cloudpayments/cloudpayments.ts
---

## Decisions (owner, 2026-11-30)

The owner has settled the five questions above. In plain terms:

1. **Cancel and resume are serialised by a per-user advisory lock with a conditional final update.** The total time is kept under 25 seconds. No row lock is held across a call to the payment provider, so the webhooks that update the subscription row are never made to wait for one.
2. **Resume adopts a provider subscription only when exactly one `Active` subscription of the account matches both amount and interval.** Several matches, or a failed `find`, is a refusal and no subscription is created. The `X-Request-ID` of a provider call is derived from the row id and the cancellation time, so a cancel, resume, cancel sequence within the provider's one-hour window does not replay the first answer. The owner has no CloudPayments test terminal: the provider probe before E3 runs on the live terminal with the 5 RUB tester plan (real money, a small amount), and each run needs his go-ahead.
3. **The idempotency key lives as long as the intent row.** Replay rules, the limit and what counts toward it are as built in E2: a replay is answered before any eligibility check and before the limit and does not count; a different body is 409 `idempotency_key_mismatch`; the same body on an intent that is no longer payable is 409 `idempotency_key_spent`; at most 20 intents made with a key per user in a rolling hour, counted under a per-user advisory lock. Intents made by the legacy routes and by the webhook (renewals) carry no key and are outside both. The legacy routes stay outside both. A replay answers with the intent only within 120 seconds of its creation, because a `pending` row is not an uncharged one (it stays `pending` until the pay webhook lands) and handing its payload back later could let a second charge go against the same session; after that the key is `idempotency_key_spent`. Tightened in review and confirmed by the owner on 2026-11-30.
4. **`already_subscribed` for an `active` subscription and for a `cancelled` one that still has paid time.** A `past_due` account may buy and may also cancel.
5. **The shapes are frozen as E2 built them:** an opaque `data` in `cloudpayments`, a major-unit `amount` inside `cloudpayments` (the intent's own `amount` is minor units), the row uuid as `id`, no `hasActivity`, a failure code in place of the free-text reason, and no `feedback` on cancel. `publicId` comes from the server variable `CLOUDPAYMENTS_PUBLIC_ID`; the owner confirmed it holds the same value as `NEXT_PUBLIC_CLOUDPAYMENTS_PUBLIC_ID` in Vercel.
