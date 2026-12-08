---
date: 2026-12-08
status: done
---

# CloudPayments webhook logs without secrets

## Goal

The CloudPayments webhook handlers wrote secrets and personal data to the runtime logs. The pay
handler logged the whole notification under `[CloudPayments:Pay] Payload:`: the card token used
for recurring charges (`Token`), the payer's email, the card's first six and last four digits, the
IP address and location, and the auth code. Runtime logs are readable by everyone with access to
the project and by connected tools. Only what is logged changes: no response, status code,
database write or branch of a handler.

## Files that change

- `server/webhooks/cloudpayments/log-safe-payload.ts` (new): `toLogSafePayload`, an allowlist of
  notification fields (`TransactionId`, `PaymentTransactionId`, `Amount`, `Currency`,
  `OperationType`, `Status`, `AccountId`, `SubscriptionId`, `TestMode`, `GatewayName`) plus
  `sessionId`, `planName` and `kind` from `Data`. Keys keep CloudPayments' spelling, so the new
  line is a subset of the old one.
- `server/webhooks/cloudpayments/log-safe-rows.ts` (new): `toLogSafeUserSubscription` (no
  `cardToken`, no `cardMask`, only `hasCardToken`) and `toLogSafePlan`.
- `server/webhooks/cloudpayments/log-safe-error.ts` (new): `toLogSafeError`. A failed Drizzle
  query lists every bound value in its message, so the pay handler's catch could log the card
  token on a failed write. The helper keeps the SQL text, the SQLSTATE and the driver's message.
- `server/webhooks/cloudpayments/handlers/pay.ts`, `check.ts`, `refund.ts` and
  `app/api/webhooks/cloudpayments/route.ts`: the log arguments only.
- Unit tests for the three helpers in `server/webhooks/cloudpayments/__tests__/`.

## Log lines

Changed (prefix kept):

- `pay.ts` `[CloudPayments:Pay] Payload:` logs `toLogSafePayload(payload)`.
- `pay.ts` `[CloudPayments:Pay] User Subscription by External Subscription ID:` logs
  `toLogSafeUserSubscription(row)`.
- `pay.ts` `[CloudPayments:Pay] Error processing pay webhook:` logs `toLogSafeError(error)`.
- `check.ts` `[CloudPayments:Check] Plan: … Subscription:` logs `toLogSafePlan(row)`.
- `refund.ts` `[CloudPayments:Refund] Malformed refund payload, …` logs
  `toLogSafePayload(payload)` (the raw one carried `Email` and `Data`).
- `route.ts` `[CloudPayments] Error parsing webhook payload:` logs the error's name and the body
  length (a JSON syntax error quotes a piece of the body).

Left as they are, because they log only ids, amounts, currencies, statuses and decline reasons:
every other line of `pay.ts`, `check.ts`, `fail.ts`, `recurrent.ts`, `cancel.ts`, `refund.ts` and
the route. The other lines that log a caught error (`pay.ts` pool reset and top-up, `refund.ts`,
`recurrent.ts`) are left too: the queries behind them bind ids and amounts, never card data.

## Risks

- A log search that relied on a removed field (for example an email) finds nothing in new lines.
  Search by `AccountId` or `TransactionId` instead.
- `toLogSafeError` drops the bound values of a failed pay write, which had helped debugging. The
  SQL text, the SQLSTATE and the ids in the `Payload:` line of the same request remain.

## Verification

- `pnpm vitest run server/webhooks/cloudpayments`
- `pnpm check:characterization-diff` (no characterization test asserts on a console call)
- `pnpm check`
