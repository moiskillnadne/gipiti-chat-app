---
date: 2026-12-10
status: accepted
branch: feat/topup-alt-payments
session: c999afe9-f4d2-41a3-9234-64b2614a4d1e
---

# SBP, T-Pay and SberPay for top-ups

## Context

GIPITI takes money only by card (plus Mir Pay). The CloudPayments widget can also show SBP,
T-Pay and SberPay, but our own code hides them: `createWidgetOptions`
(`lib/payments/cloudpayments-widget.ts`) sets `sbpSupport`, `tinkoffPaySupport` and
`sberPaySupport` to `false`.

A subscription needs a token for auto-renewal, and the developer docs do not say that SBP,
T-Pay or SberPay give one through `widget.pay` with a `recurrent` block. The owner has asked
the CloudPayments manager; until the answer, subscriptions stay card-only.

A top-up is a one-time payment with no token, so it can get the three methods now.

**Goal:** a user who tops up sees SBP, T-Pay and SberPay in the widget, the payment is
credited as a card payment is, and the subscription purchase does not change at all.

**Outside this plan:** subscriptions through SBP, moving to the newer `widget.start` API,
storing the payment method in the database.

## What already works and stays as it is

- `check`, `pay`, `fail` and `refund` for a top-up read no card field
  (`server/webhooks/cloudpayments/handlers/`), so a payment without card digits passes.
- `creditTopupForIntent` (`server/modules/billing/balance.ts`) credits any intent that is not
  `succeeded`, so the `pay` notification of an SBP QR paid after the intent's 30 minutes is
  still credited. The `check` handler does refuse an expired intent; see Risks.
- The dialog learns the result from the webhook through `GET /payment-intents/{id}`, not
  from the widget alone.
- A top-up row is `topup_purchase` whatever the method, so SBP top-ups count toward the
  500 RUB threshold of API keys.
- The receipt (`buildReceipt`) is the same: SBP is an electronic payment too.

No webhook behaviour changes, so `tests/characterization/cloudpayments-webhook.test.ts`
is not touched.

## Changes

### 1. Flag `isTopupAltPaymentsEnabled`

- `server/flags.ts`: a boolean flag, default `false`, targets `user.id`, same shape as
  `isVoiceInputEnabled`. List it in `app/.well-known/vercel/flags/route.ts`.
- `app/subscription/_lib/check-topup-alt-payments-flag.ts`: reads it; a flag that cannot be
  read counts as off (copy of `app/api-keys/_lib/check-api-keys-flag.ts`).

Why a flag: how the methods behave on a phone (the jump to the bank app, which callbacks
fire, where the user lands afterwards) can be seen only with a real payment in production.
The flag lets the owner check it on his own account first. It is removed after the rollout.

### 2. Pass the choice down to the widget

- `app/subscription/page.tsx` reads the flag and passes `hasAlternativePaymentMethods`
  through `PlanCard` and `FreeSideCard` to `TopUpButton` and `TopUpDialog`.
- `lib/payments/cloudpayments-widget.ts`: `createWidgetOptions(email, hasAlternativeMethods)`
  sets `sbpSupport`, `tinkoffPaySupport` and `sberPaySupport` to that value. The default is
  `false`.
- `lib/payments/open-payment-widget.ts`: new optional input `hasAlternativeMethods`. A pure
  guard (`shouldOfferAlternativeMethods`) allows it only for a top-up payload
  (`data.kind === "topup"`, no `data.CloudPayments.recurrent`) and refuses anything it does
  not recognise, so a subscription can never get these methods by mistake. `use-payment.ts` passes nothing and
  is unchanged.
- `app/subscription/_components/top-up-dialog.tsx` passes the prop to `openPaymentWidget`.

### 3. See the method in the logs

- `server/integrations/cloudpayments/cloudpayments-types.ts`: add `PaymentMethod?: string`
  to `CloudPaymentsWebhookPayload`.
- `server/webhooks/cloudpayments/log-safe-payload.ts`: add `PaymentMethod` to
  `SAFE_PAYLOAD_FIELDS` (it names a method, not a person or a card).

### 4. Text

- `messages/ru.json`, `auth.subscription.balance.topup.declined.body`: replace
  "выберите другую карту" with "оплатите другим способом".

### 5. Coming back after the bank app

On a phone the user leaves for the bank app. If the tab survives, the widget reports
success and the current flow continues. If the tab was reloaded or the bank opened a new
one, the dialog is gone and the user sees no confirmation.

- `app/subscription/_components/top-up-recovery.ts` (pure, with tests): stores
  `{ intentId, expiresAt, amountMajor }` under its own `topup_intent_*` `localStorage` keys
  right after the widget opens; `decideTopupRecovery` follows an entry until 15 minutes
  after `expiresAt` (`TOPUP_RECOVERY_GRACE_MS`: `pay` credits an expired intent) and
  discards it after that. A throwing storage counts as "nothing stored".
- No `returnUrl` for a top-up: the payload verified in production stays byte for byte the
  same, `jsonData.returnUrl` is not documented for `widget.pay`, and the recovery is keyed
  by `localStorage`, not by the URL.
- `top-up-dialog.tsx` stores the entry after `openPaymentWidget`, clears it only when the
  success screen has been seen, not on `onFail` (the user may pick SBP or T-Pay in the same
  widget after a declined card), not on `onComplete` (redirect methods close the widget
  before the payment completes) and not on `unconfirmed`; otherwise it ends by age.
- `use-topup-recovery.ts`, used by `top-up-button.tsx`: on mount (up to 5 checks 2 s
  apart), each time the tab becomes visible and when the dialog closes (one check each) a
  live entry is checked with `checkStatusOnce` by `runTopupRecoveryCheck`
  (`run-topup-recovery-check.ts`, plain async, tested with fakes). A check never reports
  into an open dialog: it stops and keeps the entry. `succeeded` clears the entry and opens
  the dialog on its success stage (`recoveredTopup`); the dialog's own refresh on opening
  updates the balance. Anything else shows nothing and keeps the
  entry, so a user who simply closed the widget is not bothered.

### 6. Docs

- `CLAUDE.md` ("Web API client", payment screens; "Payments"): the flag, which methods a
  top-up offers, the guard for subscriptions, the recovery.
- `.cursor/rules/cloudpayments.mdc`: `PaymentMethod` values (`Sbp`, `TinkoffPay`), SBP
  refunds are asynchronous.

## Order of work

Branch `feat/topup-alt-payments` from `main` in a worktree (the current checkout is on
`docs/ru-proxy-dashboard` with uncommitted work). Code by the `coder` agent, review by the
`review` agent.

1. Changes 1 to 4 with tests, `pnpm check`, PR, merge. The flag is off, so nothing changes
   for users.
2. The owner confirms with CloudPayments that SBP, T-Pay and SberPay are active on the
   terminal.
3. Device check in production with the flag on for the owner's account (see Verification).
4. Change 5, shaped by what step 3 showed; change 6; second PR.
5. Turn the flag on for everyone. Remove the flag in a later PR.

## Tests

- `lib/payments/__tests__/open-payment-widget.test.ts`: the three flags are on when asked;
  off by default; off for a payload with a `recurrent` block even when asked.
- `server/webhooks/cloudpayments/__tests__/` (log-safe payload): `PaymentMethod` is kept,
  card fields are still dropped.
- `app/subscription/_components/__tests__/top-up-recovery.test.ts`: live, expired, missing
  and malformed entries.
- A unit test for `checkTopupAltPaymentsFlag`: a throwing flag counts as off.

## Risks

- **A method is not active on the terminal.** Expected: the widget simply does not show it.
  Checked in step 3 before the rollout.
- **Callbacks do not fire after the bank app.** The webhook credits the balance anyway;
  change 5 gives the confirmation.
- **`jsonData.returnUrl` is not in the docs of `widget.pay`.** The docs name
  `successRedirectUrl` only for the newer API. If it is ignored, recovery still works: it
  is keyed by `localStorage`, not by the URL.
- **SBP refunds are asynchronous.** The Refund notification arrives later than for a card;
  the refund handler is idempotent and needs no change.
- **A payment after the intent expired.** `pay` credits it (see above) and the cleanup cron
  deletes only intents older than 30 days. But `checkTopup`
  (`server/webhooks/cloudpayments/handlers/check.ts`) answers 13 for an intent that is
  expired or no longer `pending`. The CloudPayments docs say that for SBP `check` is sent
  before the QR or link is made, which is inside the 30 minutes; that is stated for the
  SBP link API and is not verified for the widget. If `check` comes at payment time
  instead, a QR paid late is declined (no money is taken) and `check` has to accept an
  expired top-up intent with a matching amount. The device check covers it.
- **`Data` is not echoed for these methods.** The handlers find a top-up by `Data.kind` and
  `Data.sessionId`. Without them `pay` would take the subscription branch and not credit.
  Unlikely (`Data` is the widget's own JSON); the device check confirms it in the logs.
- **Subscriptions.** Protected by the guard in `openPaymentWidget` and its test.

## Verification

- `pnpm check` on each PR.
- Locally: flag override cookie on, open `/subscription`, press "Пополнить" and confirm the
  widget is constructed with the three flags (and without them on `/manage-subscription`).
- Production, owner's account, flag on, smallest tester amount:
  1. Desktop: SBP by QR. The dialog reaches the success stage, the balance grows.
  2. Phone: SBP through the bank app, then T-Pay, then SberPay. Note for each whether the
     tab survives, which callback fires and where the browser lands.
  3. Vercel logs: `[CloudPayments:Pay]` shows `PaymentMethod`, `Data.kind: "topup"` and
     `[Topup] Credited`; note when `[CloudPayments:Check]` arrives (QR shown or paid).
  3a. Desktop: open an SBP QR, pay it after more than 30 minutes. It must be credited.
  4. Refund one SBP payment in the back office: the Refund notification debits the top-up
     pool once.
  5. `/manage-subscription`: the widget still shows cards and Mir Pay only.

## Results

- 2026-12-10: two T-Pay top-ups were credited in production (`check` approved, `pay` 12 to
  15 s later; `Data` echoed `kind: "topup"` and `sessionId`). `PaymentMethod` is
  `TinkoffPay` (gateway `Tbank`), not `T-Pay`.
- 2026-12-11: `isTopupAltPaymentsEnabled` was turned on for everyone.
- Still open: an SBP QR paid after 30 minutes, a refund of an SBP payment, subscriptions
  through these methods (waiting for CloudPayments), removing the flag.
