# Payments (CloudPayments)

### Payments (CloudPayments)

- Webhook `/api/webhooks/cloudpayments/` (HMAC-SHA256 validated): check, pay, fail, recurrent, cancel, refund. Branches on `data.kind` (`subscription` vs `topup`); top-up crediting is idempotent per intent. Refunds (`server/modules/billing/refund.ts`) debit the pool the original payment credited (floored at zero), idempotent per refund id; a fully refunded subscription is cancelled immediately.
- Notifications for SBP, T-Pay and SberPay carry `PaymentMethod` (`TinkoffPay`, `Sbp`); the top-up handlers read no card field. `PaymentIntent` table, 30-minute expiry. Client widget flow in `app/(auth)/manage-subscription/hooks/use-payment.ts`.
- Docs links + key files: `.cursor/rules/cloudpayments.mdc`, `cloudpayments-documentation.en.md`.
- Every call to CloudPayments has a 10 s limit (`fetchWithDeadline`, `server/http/`). A write that got no answer is logged as `[CloudPayments] write outcome unknown` and thrown, never read as success. A refund whose recurrent cancel got no answer answers 13, so the notification comes again.
- A `pay`, `recurrent` or `refund` answered with a non-zero code, or thrown, alerts the owner (`watchMoneyWebhook`, `payment-alerts.ts`). A handler that answers `code: 0` but leaves money for a person to sort out calls `alertPaymentProblem`, including a second payment of one top-up intent. A recurrent notification has no `TransactionId`: its reference is the recurrent `Id`.
