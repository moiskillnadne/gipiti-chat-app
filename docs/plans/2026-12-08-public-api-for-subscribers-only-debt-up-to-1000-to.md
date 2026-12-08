---
date: 2026-12-08
status: done
branch: feat/public-api-tool-deny-list
session: 1646cd48-07cb-4dce-ac05-916043b6407d
---

# Public API for subscribers only: debt up to 1000 ₽, tools refused by a short deny-list

## Context

The public API accepts tools from an allow-list, so every new agent tool type (`namespace` from Dictator TG last time) is a 400 until we add it. The allow-list exists for money: the budget is held before a request, the charge is floored at zero, so a request that costs more than the balance is our loss. On a welcome-bonus account that loss can be farmed: many free accounts, one expensive request each.

The owner's decisions (2026-12-08):
- API keys work only while the account has a paid subscription.
- A request that costs more than what was held may take the balance below zero, down to −1000 ₽. Beyond that the rest is our loss, as today, and logged.
- Then tools are refused by a short deny-list instead of allowed by an allow-list.

The deny-list stays for two reasons:
- **Fees the gateway does not report.** Probes of `code_interpreter` and `image_generation` came back with the token cost only. Charging what the gateway reports would never cover their fees.
- **Data of other users.** `file_search`, container ids and `file_id` reach state in our shared provider account.

Three PRs, in this order. Each one is safe on its own. PR 3 relies on PRs 1 and 2 being live.

## PR 1: keys only for subscribers

Rule: the account's subscription state (as `GET /me/subscription` derives it) is `active` or `cancelled`, which means a paid period is still running. `past_due` and `none` are refused. Testers buy the tester plan like anyone else.

- `server/modules/api-keys/get-api-key-access.ts`: a new state `subscription_required`.
  - Checked after `email_not_verified` and before `no_balance`.
  - Uses the same derivation as `GET /me/subscription` (`server/modules/subscription/`). Find the existing helper, do not write a second one.
- `server/api/v1/_schemas/api-key.ts`: add `subscription_required` to the access-state open enum and to the `POST /me/api-keys` refusal reasons (403 `data.reason`). Update the contract description, then run `pnpm api:spec`.
- `server/modules/public-api/authenticate-key.ts`: a new refusal `subscription_required`, checked after the flag. One read per request, the same query as above.
  - `server/modules/public-api/errors.ts`: new 403 code `subscription_required`, with Russian and English text: "API-ключи работают при активной подписке. / API keys work while the subscription is active."
  - `app/api-keys/docs/_lib/error-rows.ts`: a row for that code (the docs test enforces it).
- Web:
  - `app/api-keys/_lib/key-view.ts` and `_components/api-keys-header.tsx`: a note with a link to `/manage-subscription`.
  - `client/shared/api/api-key-error-message.ts` and `domain-error-keys.ts`: the error text.
  - `messages/ru.json` and `ru.errors.json`.
  - `app/subscription/_components/api-card.tsx`: the card states the requirement.
- Existing keys of non-subscribers are not revoked. Their requests get 403 until the account subscribes. The list and revoke work as before.

## PR 2: debt down to −1000 ₽ for API charges

The debt lives in `Balance.topup_amount`, which may go negative. The subscription pool stays ≥ 0. There is no DB constraint on either column.

- `server/modules/billing/balance.ts`, `chargeUsage`:
  - **Fix for every caller:** `fromTopup = min(remaining, max(0, topupAmount))`. Today a negative topup would turn a debit into a credit. The chat's behaviour on a non-negative balance is unchanged.
  - **New option `debtLimitMinor`** (default 0, so the chat is unchanged): the shortfall goes into the topup pool down to `−debtLimitMinor`. Only what is beyond that is the floored shortfall, as today.
  - The row records `metadata.debtAmount`, and a warning `[billing] usage charge went into debt` carries userId, apiKeyId, amounts and the transaction id.
- `server/modules/public-api/charge-api-usage.ts`: passes `debtLimitMinor`, but only while the account's subscription is still within its paid period plus a short grace (`currentPeriodEnd` + 3 days). Review of PR 1: a CloudPayments-recurring row whose webhooks never arrive stays `active` forever, and `holdsSubscription` alone would make that a 1000 ₽ credit line. Past the grace the API charge floors at zero as today. `deriveSubscriptionUiState` is not changed.
  - `API_DEBT_LIMIT_MAJOR_UNITS = 1000` goes in `lib/billing/constants.ts`, converted with the currency's minor units.
    - Departure: `chargeUsage` takes `debtLimitMajorUnits` (not minor) and converts inside its transaction, where the currency is read; `charge-api-usage.ts` passes the key only when debt is allowed. The split maths is the pure `splitCharge` (`server/modules/billing/split-charge.ts`); the permission is `server/modules/subscription/may-take-api-debt.ts`. `resetSubscriptionPool` also returns `repaidAmount`. The `debt_repayment` row shows an amount of 0 in the usage table.
    - Review fixes: debt only on a RUB balance (`chargeUsage` floors as before for other currencies). The `recurrent` Active webhook skips `resetSubscriptionPool` when `lastPaymentDate` (read before its own update; `pay` sets it on both paths) is within `RECURRENT_RESET_DEDUP_WINDOW_MS` (1 h) and `currentPeriodEnd` is still ahead, so `pay` then `recurrent` of one charge cannot refill the pool and erase the repaid debt. The repayment row is written 1 ms after the renewal row, and `getSpendProgress` ties break by `id`. The manage and balance pages drop the "extra stays on the balance" sentence when topup is not above zero.
  - Charging the estimate (the budget fallback) also goes through this path.
- **Repayment.**
  - A top-up and a bonus add to the topup pool, so they net the debt by themselves (no change).
  - Subscription renewal and purchase (`resetSubscriptionPool`): today it would discard the unspent subscription while the debt stays, so the user would pay the debt again every period. After the reset, in the same database transaction, the debt is paid from the new subscription pool: `repaid = min(newSubscription, −topup)`, the subscription goes down and the topup goes up by `repaid`.
  - The repayment is recorded as its own `Transaction` row: a new type `debt_repayment`, `amount: 0` (money moves between pools, the total is unchanged), `metadata.repaidAmount`, both balances-after.
  - It is a separate row because `chargedMinorOf` (`payment-history.ts`) reads the card charge from the renewal row's `subscriptionBalanceAfter`, and that row must stay exactly as today.
  - A migration adds the enum value (`ALTER TYPE transaction_type ADD VALUE 'debt_repayment'`, plus a journal entry).
  - The usage table shows the row as "Погашение долга по API". Its DTO type is an open enum, so check the mapper and the label map.
- **Gates need no change** (they read `total = subscription + topup`):
  - the chat (`turn-balance.ts`) refuses while `total` is too low;
  - the API hold (`api-budget.ts`, Lua `math.max`) holds nothing while in debt, so 402 `insufficient_balance`;
  - `getApiKeyAccess` answers `no_balance`.
- **Refund of a top-up while in debt:** `planRefundDebit` stays floored (no debit from a negative pool). This is noted, not changed.
- **UI:**
  - `app/subscription/_components/balance-hero.tsx`: a negative topup or total renders with the minus sign (check `formatCurrency`), plus one line: "Долг по API: X ₽. Погасится при пополнении или продлении подписки."
  - `components/token-usage-summary.tsx`: same sign check.
  - The spend banner at 100% while in debt is acceptable; it is noted.
- Tests:
  - `charge-usage-shortfall.test.ts` and `charge-usage.integration.test.ts` keep the zero floor for the default.
  - New cases: debt within the limit, debt beyond it, a negative topup on the next charge (the debit-to-credit bug), and repayment on renewal (a separate row, the renewal row unchanged).
  - `api-key-billing.integration.test.ts`: an API charge above the hold leaves the balance negative and the next request gets 402.
  - Characterization: none pins the floor (scout), so `check:characterization-diff` stays clean.

## PR 3: tools refused by a deny-list

`server/modules/public-api/validate-request-body.ts`. Everything passes except:
- `code_interpreter`, `image_generation`, `file_search`: fees missing from the reported cost, or shared stored state;
- `shell` with an `environment` other than `local`: hosted container;
- `container`, and any type starting with `code_execution` (Anthropic code execution: a container fee, not probed);
- every type starting with `web_search`, under the existing rule: only exact `web_search` on `/v1/responses` for a priced `openai/` model. Gemini under-reported its billable searches, and Grok ignores the cap. `web_search_options` stays refused;
- the same checks inside a `namespace`. A namespace member may now be any type that is not denied.

Departure: search-like types (`web_search*`, `google_search*`, `google_maps`, any `*_search` except `tool_search`, e.g. `x_search`) are refused with the search tools (billed per call, not priced); a `web_search` inside a namespace is refused (the estimate prices only a top-level one); types are compared case-insensitively.

Stored references (`file_id`, `file_url`, `previous_response_id`, `conversation`, `prompt`) and file parts stay refused, as today. An unknown type passes: the gateway drops a type it does not know (probed). A fee it does report is charged, and the debt covers an overrun. A fee it does not report is invisible in the charge; that is the accepted risk, and the request log's `unrecognizedToolTypes` is how a new hosted tool is spotted. A namespace inside a namespace is refused.

Docs: the docs page tools line (`messages/ru.json`), CLAUDE.md ("What is refused" and the debt in Billing / Public API), the `requirements.md` note, and a `spike-findings.md` line.

## Order of work

1. PR 1 on a branch from `main`: coder subagent, review agent, `pnpm check`, PR.
2. PR 2 from `main` after PR 1 is merged (both touch `CLAUDE.md`): coder, review, `pnpm check`, `pnpm test:integration` (billing and public API suites), PR.
3. PR 3 after PR 2 is merged.

## Risks

- **Subscribers without a renewal:** a subscription that ends while in debt keeps the debt until the next purchase. A top-up needs a subscription (`subscription_required`), so it cannot pay the debt earlier. Accepted.
- **Concurrent requests near zero:** eight slots per account can overrun together. Each charge stops at −1000 ₽, so the debt never passes the limit; the rest is lost and logged.
- **The cost of PR 1's check:** it adds one subscription read per public API request. It is the same query the subscription page uses; if logs show load, cache it in Redis for a minute.
- **The `ALTER TYPE … ADD VALUE` migration** cannot run inside a transaction block in older Postgres. Check how earlier enum migrations in `server/db/migrations/` were written and copy them.
- **Hosted tools whose fee the gateway does not report** pass if their type is unknown to us. Watch for `[public-api] cost above the hold` after PR 3.

## Verification

- Every PR: `pnpm check`. PR 2 and PR 3: `pnpm test:integration` with `TEST_POSTGRES_URL` on `gipiti_test`.
- PR 1, locally on `pnpm dev` with the flag cookie:
  - a non-subscriber's key gets 403 `subscription_required`;
  - after a tester subscription is assigned, the same key gets 200;
  - `/api-keys` shows the note.
- PR 2, locally: set a tiny topup on a subscribed test user, send a request whose cost exceeds the hold, then check:
  - the balance is negative and the transaction has `debtAmount`;
  - the next request gets 402;
  - a `resetSubscriptionPool` call writes one `debt_repayment` row and leaves the renewal row as before;
  - `/subscription` shows the debt line.
- PR 3: a unit table of tool types (allowed, denied, nested in a namespace). After the deploy, Dictator TG on production with its full tool set, and `[public-api] request` in the Vercel logs.
