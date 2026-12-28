# Payments (CloudPayments)

### Payments (CloudPayments)

- Webhook `/api/webhooks/cloudpayments/` (HMAC-SHA256 validated): check, pay, fail, recurrent, cancel, refund. Branches on `data.kind` (`subscription` vs `topup`); top-up crediting is idempotent per intent. Refunds (`server/modules/billing/refund.ts`) debit the pool the original payment credited (floored at zero), idempotent per refund id; a fully refunded subscription is cancelled immediately.
- Notifications for SBP, T-Pay and SberPay carry `PaymentMethod` (`TinkoffPay`, `Sbp`); the top-up handlers read no card field. `PaymentIntent` table, 30-minute expiry. Client widget flow in `app/(auth)/manage-subscription/hooks/use-payment.ts`.
- Docs links + key files: `.cursor/rules/cloudpayments.mdc`, `cloudpayments-documentation.en.md`.
