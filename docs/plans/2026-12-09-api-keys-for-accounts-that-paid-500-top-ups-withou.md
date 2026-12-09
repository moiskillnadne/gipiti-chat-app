---
date: 2026-12-09
status: accepted
branch: feat/api-keys-paid-threshold
session: f72841e7-0cb6-46ea-8657-a1138dba96c6
---

# API keys for accounts that paid 500 ₽, top-ups without a subscription, refusals readable in any client

## Context

The owner's 5 ₽ tester subscription ended and his API key stopped working: the public API refuses every request of an account that does not hold a subscription (403 `subscription_required`). Keeping a subscription running only to use a key is inconvenient. The subscription rule exists to stop farming: many free accounts, each spending its welcome bonus on one expensive request. Lifetime payments stop farming just as well.

Dictator (a Telegram bot) did get our error. The 403 body had a readable `error.message`, but Dictator did not show it, so the user could not tell what happened. Better texts help clients that show `error.message` (Cursor, Cline, the OpenAI SDK). Clients like Dictator need the reason delivered as a normal model answer.

Owner's decisions (2026-12-09):
- A key may be issued and used once the account has paid **at least 500 ₽ in total**: real card charges (subscription purchases and renewals, top-ups) **minus refunds**. Bonuses and adjustments do not count. Testers have the same threshold.
- **Debt** down to −1000 ₽ stays for holders of a subscription only (`mayTakeApiDebt` is unchanged). Without a subscription an API charge floors at zero, as in the chat.
- **Top-ups no longer require a subscription.**
- **A per-key option, "errors as answer"** (off by default). For a key with the option on, access and money refusals come back as a 200 model answer whose text is the reason. Every key also gets more specific error texts.

Three PRs against `main`, each on its own branch in its own worktree off `origin/main`. The current checkout has uncommitted work and is left alone.
- PR A is independent of the other two.
- PR C is built on PR B (shared files: `authenticate-request.ts`, `errors.ts`, the `ApiKey` schema, migrations). Its branch is cut from PR B's branch, and its PR is opened against `main` after PR B merges.

## PR A: top-ups without a subscription

- `server/modules/payments/check-intent-eligibility.ts`: drop the `state === "none"` → `subscription_required` refusal for `kind: "topup"`.
  - The `getLatestSubscription` read goes too, if nothing else uses it.
  - The flag, RUB-only and bounds checks stay.
- `app/api/topup/create-intent/route.ts` (legacy route): drop its copy of the check.
- Contract and schema descriptions: `server/api/v1/payment-intents/contract.ts:46` and `server/api/v1/_schemas/me.ts:30`.
  - The code `subscription_required` stays in the error schema for old clients. It is no longer produced for a top-up.
- UI: `app/subscription/page.tsx` shows `FreeSideCard` when there is no paid state, and the top-up button lives only in `PlanCard`. Add the existing `TopUpButton` to `FreeSideCard`, under the same rule: `isTopupEnabled()` and `topup` bounds not null.
  - `top-up-button.tsx`: fix the comment that says it inherits the paid-state visibility.
- Tests:
  - `check-intent-eligibility.test.ts`, `create-payment-intent.test.ts` and `payment-intents-http.test.ts` flip to "eligible without a subscription".
  - `tests/characterization/payment-intents.test.ts:313` ("403 for a user who never subscribed") changes on purpose. The PR body says so and the PR carries the `characterization-change` label.
- CloudPayments webhooks already credit a top-up without looking at the subscription, so no change there.
- Docs: the "Payment intents" paragraph in CLAUDE.md.

## PR B: the 500 ₽ payment threshold replaces the subscription rule for API keys

**Data**
- `lib/billing/constants.ts`: `API_KEYS_MIN_PAID_MAJOR_UNITS = 500`.
- New `server/modules/billing/queries/sum-net-card-payments.ts`, function `sumNetCardPaymentsMinor(userId)`, over RUB rows only (debt and plans are RUB-only):
  - It adds up `chargedMinorOf` over the rows matched by `isRealCardCharge` (`queries/list-card-payments-page.ts`). That predicate already excludes the zero renewal written when a subscription ends and the tester cron's card-less renewal.
  - It subtracts the sum of `metadata.refundedAmount` over `type = 'refund'` rows.
  - It floors the result at 0.
  - The CASE expression must stay equal to `chargedMinorOf`: reuse its rule and pin it with a test.
- **Migration `0060`**: a partial index `transaction_user_payment_idx ON "Transaction"(user_id) WHERE type IN ('subscription_purchase','subscription_renewal','topup_purchase','refund')`, with `lock_timeout = '5s'` as `0055`–`0057` do.
  - Add the journal entry and the `schema.ts` index entry.
  - The query names those types explicitly so the planner can use the index. It runs on every paid public API request.
  - Add "Common Gotchas" #18 in CLAUDE.md.
- New `server/modules/api-keys/get-api-payment-progress.ts`: returns `{ paid: Money, required: Money, isMet }`.

**Rule**
- `get-api-key-access.ts`: `holdsSubscription` is replaced by the progress check.
  - New state `purchase_required`, at the same position in the order: flag → email → payments → balance.
  - The access result carries the progress.
- `authenticate-request.ts`: the `holdsSubscription` check after the limiters becomes the progress check.
  - The refusal is a new code `purchase_required` (403, `permission_error`) in `errors.ts`.
  - Its message says how much is paid, in Russian and English: "Для API нужно оплатить в GIPITI от 500 ₽ за всё время (подписка или пополнение). Оплачено: 5 ₽. Пополнить: https://gipiti.ru/subscription / …".
  - `subscription_required` is removed from the public table: nothing produces it any more, and the docs test requires every code to have a row.
- `handle-models.ts`: `GET /v1/models` stops checking payments (a new option of `authenticatePublicRequest`). A model list costs nothing, and Dictator reads it before it chats, so the refusal (and in PR C the answer) reaches the chat request. The key, flag and email checks stay.
- `issue-api-key.ts`: refuses with 403 `data.reason: "purchase_required"` and `data.paid` / `data.required`.
- `holdsSubscription` stays for payments (`already_subscribed`). `mayTakeApiDebt` is unchanged.

**Contract** (`server/api/v1/_schemas/api-key.ts`, `me/api-keys/contract.ts`)
- Add `purchase_required` to the access-state open enum and to the POST refusal reasons.
  - `subscription_required` stays listed (no longer emitted), so the change is additive for oasdiff.
- `access.payments: { paid, required } | null`: optional, Money, for the UI.
- Update the descriptions, then run `pnpm api:spec`.

**Web**
- These files switch from "subscribe" to "paid X of 500 ₽, top up or subscribe", with links to `/subscription` and `/manage-subscription`:
  - `app/api-keys/_lib/key-view.ts`
  - `_components/api-keys-header.tsx`, `api-keys-gate.tsx` (the prop `hasSubscription` becomes the progress), `api-keys-view.tsx`
  - `app/subscription/_components/api-card.tsx`, `_lib/load-api-card-data.ts`
  - `client/shared/api/api-key-error-message.ts`, `domain-error-keys.ts`
  - `messages/ru.json` (`apiKeys.header.*`, `apiKeys.gate.*`, `apiKeys.card.*`, docs rows), `messages/ru.errors.json` (a new `api.apiKeyPurchaseRequired`)
  - `app/api-keys/docs/_lib/error-rows.ts`

**Tests**
- Unit: `get-api-key-access`, `issue-api-key`, `handle-generation`, `handle-models`, `errors`, `api-keys-http`, `key-view`, `api-key-error-message`.
- Integration, real Postgres, for `sumNetCardPaymentsMinor`:
  - purchase, renewal and top-up count; the zero renewal and the tester renewal do not;
  - a refund subtracts; a non-RUB row is ignored;
  - a planner assertion that the partial index is used, like `list-transactions.integration.test.ts` does.
- `tests/integration/helpers.ts` and the `__integration__` suites that seed a subscription for API access now seed a payment.

## PR C: "errors as answer" per key, clearer texts

**Key option**
- **Migration `0061`**: `ApiKey.answer_errors_as_text boolean NOT NULL DEFAULT false`. Drizzle field `shouldAnswerErrorsAsText`.
- DTO field `answerErrorsAsText: boolean`. It is an optional input on POST and PATCH (`api-key.ts`), passed through `createApiKey` and `updateApiKey`.
- UI: a switch in `create-key-dialog.tsx` and `key-edit-form.tsx`, labelled "Показывать ошибки как ответ модели".
  - Hint: for chat clients that hide API errors (Dictator, Open WebUI). Do not turn it on for scripts and n8n, because a refusal then arrives as a successful answer.
  - Texts go in `ru.json`.
  - `/api-keys/docs` gets a short section on the option.

**The answer**
- `authenticate-key.ts`: `AuthenticatedApiKey` gains `shouldAnswerErrorsAsText`. The `revoked`, `expired`, `disabled` and `email_not_verified` refusals carry the key's flag too (the row is known there). An unknown or malformed key never has it.
- New pure module `server/modules/public-api/refusal-as-answer.ts`, function `buildRefusalAnswer({ shape, isStream, model, text, code })`, answers 200 in the request's shape:
  - **chat**: a `chat.completion` with one assistant message, `finish_reason: "stop"` and zero usage. Streamed, it is SSE chunks (role plus content, then stop) and `data: [DONE]`.
  - **Responses**: a `response` object with `status: "completed"` and one `output_text` message. Streamed, it is the event sequence `response.created` … `output_text.delta` … `response.completed`.
  - The ids look like `chatcmpl-…` / `resp-…`. `model` is the requested string. The header `x-gipiti-error-code: <code>` lets a script still tell a refusal apart. Built after `__tests__/gateway-fixtures.ts`.
- `handle-generation.ts`: when the key's flag is on and the code is one of `purchase_required`, `insufficient_balance`, `key_spend_limit_reached`, `api_key_revoked`, `api_key_expired`, `api_disabled` or `email_not_verified`, the refusal becomes that answer.
  - The body is read for shape, stream and model. If it cannot be read, the standard error goes out.
  - The paths are the same as today: nothing is charged, and the holds and slot are released as before.
  - The request log keeps `errorCode`, adds `isAnsweredAsText: true`, and stays at `warning` level.
- `invalid_api_key`, 429s, validation, model errors and 5xx keep their status codes for every key. `GET /v1/models` keeps the standard error.

**Texts** (all keys, `errors.ts` plus the `message` override)
- `insufficient_balance` gives the current balance from `getBalance`, read on the refusal path only: "Недостаточно средств на балансе GIPITI (сейчас −12,40 ₽). Пополните: https://gipiti.ru/subscription".
- `key_spend_limit_reached` gives the limit and when it resets: "Месячный лимит этого ключа (500 ₽) исчерпан. Он обновится 1-го числа по Москве; изменить лимит: https://gipiti.ru/api-keys".
- `api_key_revoked` says why (password reset, "log out everywhere", by hand) and links to `/api-keys`.
- Amounts are formatted with the currency's minor units. A text never echoes request content or the key's name.
- Rule for the answer text: Russian first, then a blank line, then English.

**Tests**
- Unit:
  - `refusal-as-answer` for 4 shapes × 2 modes, structurally, with the SSE parsed;
  - `handle-generation` with the flag on and off for each listed code;
  - `invalid_api_key` is never answered as text;
  - the API keys schema, the HTTP tests and `docs-lib`.
- Integration, `public-generation.integration.test.ts`: a flagged key on an empty balance gets a 200 answer, and no `Transaction` is written.

## Order and verification

1. PR A and PR B in parallel worktrees, written by the `coder` subagent and reviewed by `review`, as the project's agent roles say. Then PR C on PR B's branch.
2. Each PR: `pnpm check` (typecheck, lint, unit, build). `pnpm test:integration` for B and C (local `gipiti_test`). `pnpm check:characterization-diff` (A changes one test on purpose). `pnpm api:spec` once the contract has changed.
3. Locally, on the dev server with the flag override cookie and a seeded user:
   - a user without a subscription and with 0 ₽ paid sees "paid 0 of 500 ₽" on `/api-keys` and can top up from `/subscription`;
   - with 500 ₽ paid, a key is issued; `curl` with a key under the threshold gets 403 `purchase_required` with the paid amount;
   - after the option is turned on, the same request (plain and `stream: true`, `/v1/chat/completions` and `/v1/responses`) gets 200 with the text;
   - `GET /v1/models` answers the list.
4. After deploy: the owner retries Dictator TG with his key. Check `[public-api] request` in the Vercel logs: the `errorCode` and `isAnsweredAsText` fields.

## Risks

- An index build on a large `Transaction` table takes a lock. The `lock_timeout` makes the deploy fail and retry instead of stalling every charge, as in `0055`–`0057`.
- A 200 refusal can mislead an automated client. That is why the option is off by default, the UI warns about it, and the header carries the code.
- A user without a subscription may still read their balance state as "free" on `/subscription` after a top-up (`balance-view-state.ts`). PR A checks how the page reads with a top-up balance and no subscription, and adjusts the copy if it is wrong.

## PR B: departures from the plan (recorded at implementation)

- `shouldCheckPayments` is a field of the `deps` argument of `authenticatePublicRequest`, not a fifth parameter (Biome's `useMaxParams` allows four). `handle-models.ts` passes `{ ...deps, shouldCheckPayments: false }`.
- `access.payments` is `null` only while the state is `disabled`; for every other state it carries the progress.
- `purchase-required-message.ts` (new, `server/modules/public-api/`) builds the per-request text with `formatCurrency`; the default text in `PUBLIC_API_ERRORS` has no amount.
- The web keeps a `subscription_required` branch in `api-key-error-message.ts` and its text key `api.apiKeySubscriptionRequired`, for an old server answer; nothing produces it any more.
- Integration tests: `seedCardPayment` (new, `tests/integration/helpers.ts`) seeds a 500 RUB top-up row; the public API suite filters that row out of `readTransactions`.
- Review fixes: "Пополнить" is offered (gate step, header, API card) only when `canTopUp` is true: `isTopupEnabled()` and `me.topup !== null`, computed in the page loaders and passed down. Otherwise the primary action is "Оформить подписку" and the copy offers no top-up. The index type filter is an SQL literal list (a bind parameter would stop a generic plan from proving the partial-index predicate), the RUB exponent is the constant `RUB_MINOR_UNITS` (no lookup per request), and the threshold is interpolated into the texts.
- Accepted risk: on a re-subscribe where CloudPayments delivers `recurrent` before `pay` (or a duplicate concurrent `pay`), two counted rows may be written for one charge, so the sum can overcount. Accepted because the payments list has the same weakness and both the plan price and the minimum top-up are at least 500 RUB. The alternative, summing succeeded `PaymentIntent` rows, was not taken.
- PR B's UI assumes the top-up PR (PR A) merges first; otherwise it degrades to "Оформить подписку" through the `canTopUp` check.

## PR C: departures from the plan (recorded at implementation)

- `purchase-required-message.ts` now returns the two parts of the text (`buildPurchaseRequiredText`, a `BilingualText`); the joined `buildPurchaseRequiredMessage` was removed because nothing else used it. The new `refusal-texts.ts` holds every refusal text as `{ ru, en }`, with `toErrorMessage` (" / ") and `toAnswerText` (blank line), and `errors.ts` takes its defaults for `api_key_expired`, `api_disabled` and `email_not_verified` from it.
- `authenticatePublicRequest` returns `refusal: { code, shouldAnswerAsText, text }` next to `response` (plan: `{ code, answerAsText, message? }`); `text` is the `{ ru, en }` pair, so the answer can use the Russian-then-English layout.
- The texts follow the brief's wording, not the plan's shorter one (for example "Недостаточно средств на балансе GIPITI (сейчас: -12,40 ₽). Пополните баланс или оформите подписку: ...").
- Links: `api_key_expired` and `api_key_revoked` point to `/api-keys`, `email_not_verified` to `/subscription/verify-email`, `api_disabled` to the site root (`/api-keys` is a 404 while the flag is off).
- Money texts (`build-money-refusal-text.ts`) read `getBalance` and `getMinorUnits` only on the refusal path and fall back to RUB with exponent 2 and no number when the read fails or the account has no balance row. The balance text is built for every key, so a key with the option off also gets the balance in its 402.
- The responses stream and object follow OpenAI's real shape (`created_at`, `usage` with zeros, `annotations`, `sequence_number`); `__tests__/gateway-fixtures.ts` has only a minimal answer, so it was not a template. No top-level `output_text` (it is an SDK property, not part of the wire object).
- `app/api-keys/docs/_lib/error-rows.ts` is unchanged: no code was added or removed, the rows only name codes and statuses. The docs page gets a new card (`AnswerErrorsCard`, `apiKeys.docs.answerErrors`).
- The key list row shows "ошибки как ответ" in the grey line under the name when the option is on and the key is active.
- The `ApiKey` schema field is `answerErrorsAsText: boolean`, required in the key DTO (an added response field, additive for oasdiff).
- Review fixes: `GET /v1/models` answers the normal list (200) for a key with the option on that is refused as `api_key_revoked`, `api_key_expired`, `api_disabled` or `email_not_verified` (the plan said it stays unchanged), so a client such as Dictator, which reads the list before it chats, reaches the chat call where the reason is shown. Unknown keys, rate limits and option-off keys are unchanged.
- The money figures in the texts come from the reservation result (`availableMinor`/`requiredMinor`, `limitMinor`/`spentMinor`), not a second `getBalance` read; `getBalance` stays only as the fallback for `no_balance`, and the RUB exponent is the constant. For a hold too small for the minimum output only the held amount is known, so only "available" is shown; a key-limit refusal carries no required amount, so "needs X more" is not shown.
- "Open WebUI" is no longer named as an example (not verified to hide errors); only Dictator is. The plan's hint line above still says it and is left as history. The docs card also warns that structured-output requests (`response_format: json_schema`) get text and fail to parse; `message.refusal` is not set.
- Accepted risk: every 402 now tells the key holder how much the account has available (the owner wanted the balance in the text).
