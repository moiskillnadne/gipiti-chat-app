# Referrals

A friend who signs up through a link gets a bonus for their first payment at once, and the inviter gets
the same after a hold. Rules and numbers: `docs/plans/2026-12-28-referalnaya-programma-privedi-druga.md`,
constants `REFERRAL_*` in `lib/billing/constants.ts`, the calculation in `lib/billing/referral-bonus.ts`
(importable by client code). The same rules are promised in section 17 of the offer: changing one needs a
new edition, published 7 days ahead.

- The offer keeps the old terms for payments already made, but the amounts are computed from the constants
  at settlement: a lower percent would also take part of a friend's bonus back. Before changing a
  `REFERRAL_*` amount, store the terms in the row or choose them by `paid_at`.
- `recordReferral` writes the one `Referral` row of an invited account at sign-up. A blocked row
  (`blocked_reason`) is never paid. A failure there cannot be retried (the code is stored nowhere
  else), so `registerUser` alerts the owner. Logs never name both accounts on one line.
- `reconcileReferral` is the only writer of a row's money fields. It derives them from the friend's
  `PaymentIntent` and `refund` rows under `FOR UPDATE`, so a repeat changes nothing. Its lock order
  (row, inviter advisory lock, friend's balance, inviter's balance) must hold for any new caller.
- The qualifying payment is chosen once: `payment_intent_id` never changes. "First" is by the time of
  crediting (`PaymentIntent.updated_at`), so nothing may rewrite a `succeeded` intent later.
- `friend_bonus_minor` is what the bonus is worth after refunds, not what is left on the balance: a
  take-back floored at zero still lowers it, so it is not tried again. A paid inviter bonus stays.
- Callers: the CloudPayments route after an accepted `pay` or `refund`
  (`server/webhooks/cloudpayments/referral-hook.ts`) and the `referral-rewards` cron, which redoes
  whatever the webhook missed. Neither may change a payment's outcome.
- `reconcileReferral` sends nothing: it returns a notice to the one call that paid the inviter, and
  that caller runs `notifyReferrer`. The webhook waits 2 s for the reconcile and never for the email;
  running over is logged, not alerted. The cron sends beside its payouts, stops taking rows after
  240 s (`remainingCount`) and starts no email after 280 s. A letter is not retried: a failed or
  skipped one is only logged, and one cut off with the function after the commit is lost.
- `User.referral_code` is filled by the database default. The API shows it only inside the owner's
  link (`GET /me/referral`).
- Who may invite is one query, `queries/find-eligible-referrer.ts`, shared by sign-up and by the
  link page.
- `isReferralProgramEnabled` (default off) hides the program: the account section, `GET /me/referral`
  and the link page, which asks the **inviter's** flag. Recording a referral, the friend's
  `firstPaymentBonus` of `GET /me` and every promised bonus ignore it.
- Nothing shown to an inviter may identify a friend (no id, email, name or payment amount), and the
  link page never says who invited. Days go out without a time of day. Our code hands `/i/<code>` to
  analytics and client logs as `/i` (`maskInviteCode`); a failed lookup logs no query values.
- `queries/rank-referrer-rows.ts` says which held rows the monthly limit leaves no place; the
  inviter's list and totals read it, and it must keep the order the payout counts in.
