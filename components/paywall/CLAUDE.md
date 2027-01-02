# Paywall window

The window of the chat that shows the price and takes the payment in place. Server side (who may
see it): `server/modules/paywall/CLAUDE.md`. Plan:
`docs/plans/2027-01-02-paywall-s-tsenoy-v-chate.md`.

## Where things are

- `paywall-provider.tsx`, mounted once in `app/(chat)/layout.tsx`. Until `GET /me/paywall` says
  `isEligible`, and on an error, the chat keeps today's banner and quota dialog. The chat reaches
  it through `paywall-context.ts` (`null` outside the layout) and `use-paywall-chat.ts`.
- `paywall-rules.ts` (pure): visits, thresholds, epochs, the cut-answer notice, the heading.
  `paywall-memory.ts` keeps it per account in `localStorage`, with the tab's memory as fallback.
- `use-paywall-triggers.ts`: after an answer (2 s), a new visit (1 s), at once for a cut answer
  or a refused request. Only these two ignore "the user is busy" and "one window a visit".
- An answer may end before `GET /me/paywall` has answered: it is kept and handled first once the
  account turns out eligible. A new request drops it, cancels a waiting window and forgets the
  last key (the Enter that sent it is not typing). A kept cut answer no longer opens at once: it
  reads the balance first, and stays quiet over another chat or a busy user (`canOpenKeptCut`).
- A window held off by a recent key alone waits the pause out, 10 s in all; a draft, dictation,
  an answer or an overlay drops it.
- `paywall-root.tsx` and everything under it loads on demand (`next/dynamic`): do not import it,
  or the payment hooks, from a file of the chat bundle.
- `use-paywall-payments.ts` drives `usePayment` and `useTopupFlow`; `paywall-view.ts` picks the
  screen.

## Never a second payment while one is unresolved

- `paywall-payment-marker.ts` is one record per account, shared by the tabs. It holds the intent
  from the moment the widget reports the payment (not from its opening: a widget closed without
  paying blocks nothing) until someone sees that intent succeed, or 45 minutes pass.
- A hold another tab reports stops the payment this one is still creating. The released intent is
  read from the event's `oldValue`, so it is not lost when no render comes between the events.
- When a hold shown from the marker goes, the tab asks about that intent once: paid shows the
  success (only the data is read again if the window is shut), not paid the offer, no answer
  keeps «not confirmed». Never straight back to a pay button.
- A tab whose own attempt was declined drops that decline for good once it learns of a held
  payment (`dropDecline`): it must not come back, with its «try again», when that one succeeds.
- While it is held, the window shows «not confirmed» for both kinds of payment. `subscribe` and
  `submitTopup` read it again before making an intent.
- `useTopupFlow` does not say that the widget reported: `isTopupReported` reads it from
  the same intent entering «processing» again. A change to how that hook sets its stage must keep
  `tests/e2e/paywall.test.ts` green.

## When it must stay out of the way

- A cached `GET /me/paywall` of before the layout appeared counts as unknown (a payment on
  another screen), and it is read again when the balance's epoch changes.
- By itself a shut window reopens only for a recovered «declined» or success, and never while
  the user is busy. A payment still being confirmed is shown when the user opens the window.
- «Получить ответ» is offered only while the refused question is the chat's last one with no
  answer: sending an answered one again would replace the answer and charge for it.
- A window whose code does not load makes the provider act as for an account that is not
  eligible, and the refusal that met it opens today's dialog.

## Rules

- The legal text under the price is approved by the owner word for word (`paywall-legal.tsx`,
  `paywall.period.*` and `paywall.legal.*`); a unit test and an e2e pin it.
- Every word about the period follows the offered plan: a tester's plan is a short one.
- Amounts come from `GET /plans`, the balance and constants, never from a translation string.
- What the window must not interrupt reports itself with `useReportPaywallBusy`; an open dialog,
  sheet or menu is found in the DOM by its role (`paywall-busy.ts`).
- The preview (`?paywall=50|75|empty`, testers) writes no memory and sends no `paywall_*`
  events; its payments and their events are real.
- A window that opens on a held or recovered payment shows no price: no `paywall_*` events, and
  `showNumber` stays. A held one still takes the visit and the passed thresholds (`markShown`).
  A recovered result that still waits for the window counts as one, however it is opened.
- e2e: `tests/e2e/paywall.test.ts` (seed in `tests/e2e/helpers/paywall-seed.ts`).
