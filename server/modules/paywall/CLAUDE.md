# Paywall

The window in the chat that offers a subscription or a top-up with its price, to an account that
has never paid. Plan: `docs/plans/2027-01-02-paywall-s-tsenoy-v-chate.md`.

- `GET /me/paywall` (`load-paywall.ts`) is the only source. `isEligible`: the flag
  `isPaywallEnabled` is on for the user, `sumNetCardPaymentsMinor` is 0 (a fully refunded account
  counts as never paid), `holdsSubscription` is false and the balance is in RUB or has no row
  (`paywall-access.ts`). `isPreviewAllowed`: the flag and `User.isTester`, for `?paywall=`.
- The web chat of every user calls it, so with the flag off it runs no query. The other facts are
  read only when one of the two booleans is true; otherwise they are `false` and `null`.
- A failed money read fails the request (the client keeps the old banner and dialog); a flag or a
  bonus that cannot be read counts as off.
- The response carries no prices and no payment links: the mobile app uses the same API.
