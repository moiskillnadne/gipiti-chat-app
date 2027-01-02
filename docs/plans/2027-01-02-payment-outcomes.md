---
date: 2027-01-02
status: done
branch: fix/payment-outcomes
---

# Payment outcomes: what the two payment screens show

## Goal

A widget that is only closed is not a failure, a real decline stays visible on both screens, and a
payment the widget reported as paid is never shown as declined.

## Files

- `app/(auth)/manage-subscription/`: `hooks/use-payment.ts`, `utils/payment-utils.ts`,
  `utils/payment-recovery.ts`, `manage-subscription-page-client.tsx`
- `components/payment-loading-overlay.tsx`, `messages/ru.json`
- `app/account/_components/`: `use-topup-flow.ts`, `top-up-dialog.tsx`
- `tests/e2e/payments.test.ts` and the unit tests next to the changed code

## Order

1. Reproduce in e2e against the unchanged code.
2. Both screens pass `isCancelDeclined: false`; the hooks' default stays.
3. The purchase page shows `declined` and `create_failed` in the overlay, with no failure toast.
4. `onFail` after `onSuccess` changes nothing on screen, in both hooks.
5. The paid intent is kept in `localStorage`, so recovery never reports it declined.
6. A declined screen follows a payment another tab reported, when the tab becomes visible.
7. A dismissed decline is kept in `localStorage` and is not reported again on reload.

## Risks

- A declined stored payment is shown again on reload until the user dismisses it.
- If the other tab's payment already succeeded, its entry is gone and this tab keeps the declined
  screen; the server refuses a second subscription (`already_subscribed`).
- The overlay takes no focus on purpose: the CloudPayments widget may still be open above it.

## Verification

`pnpm check`, `pnpm exec playwright test tests/e2e/payments.test.ts`.
