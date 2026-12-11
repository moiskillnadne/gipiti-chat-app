---
date: 2026-12-11
status: done
branch: feat/signup-bonus-limits
session: 629c1dac-2570-49df-8fdd-7d21c237118b
---

# Limit new-user bonus farming

## Context

A new account can collect up to 200 RUB of free balance: welcome 50 (at sign-up), email confirm 100, quiz 50 (`lib/billing/constants.ts`). On 2026-12-10/11 one visitor (one address, `95.27.118.79`, one browser) looped sign-out → register → verify → spend, creating about 6 accounts an hour apart in one browser. They used dotted variants of Gmail addresses, which all land in one inbox, and drained each account on expensive models. The sign-up limiter (20 an hour per address) never fired. Since PR #373, `getClientIp` sees the real visitor behind the RU nginx proxy.

Goal: a repeat sign-up still gets an account but **no bonuses**. Mobile carriers share addresses (CGNAT), so we withhold the bonus instead of refusing sign-up. The decision is made once, at sign-up, stored on the account, and read by all three grants. Also mask the email in the verification-email log line.

## Rules (decided at sign-up, inside the account-creating transaction)

An account gets no welcome, email or quiz bonus when, checked in this order:

1. **`same_mailbox`**: another account has the same *canonical* email. The canonical email is a new `canonicalizeEmail()`:
   - lower-case and trim;
   - drop `+tag` for every domain;
   - `gmail.com` / `googlemail.com`: drop dots, domain becomes `gmail.com`;
   - Yandex aliases (`yandex.ru`, `ya.ru`, `yandex.com`, `.by`, `.kz`, `.ua`): `.` becomes `-`, domain becomes `yandex.ru`.

   It is used only for this check. Login and the unique index keep using `normalizeEmail`, which does not change.
2. **`device`**: the browser carries a device cookie that another account was registered with in the last 30 days. Web only.
3. **`address`**: 2 or more *bonus-eligible* accounts were already registered from the same address key in the last 24 h. The key is `toRateLimitIpKey(ip)`, so an IPv6 address counts as its /64. The check is skipped when the address is unknown, or when it is one of `TRUSTED_PROXY_IPS`, which means the proxy secret is broken: all of Russia would share one key. That case logs a warning.

The numbers are named constants in a new `server/modules/auth/signup-bonus-policy.ts`: `SIGNUP_BONUS_ACCOUNTS_PER_ADDRESS = 2`, `SIGNUP_BONUS_ADDRESS_WINDOW_MS = 24 h`, `SIGNUP_BONUS_DEVICE_WINDOW_MS = 30 d`.

Concurrency: the checks and the insert run in `createAccount`'s transaction, under `pg_advisory_xact_lock` keyed on the address key. Parallel sign-ups from one address therefore cannot both pass. With no address, there is no lock.

Every sign-up logs one line, `[signup] bonus`, with `{ userId, decision: "granted" | "withheld", reason, ipKey, addressAccounts24h, hasDeviceId, platform }`. It carries no email.

## Data (migration `0062_user_signup_bonus_signals.sql`, `lock_timeout = '5s'`)

New nullable columns on `User`:
- `email_canonical varchar(320)`: backfilled in the same migration by a SQL `CASE` that mirrors `canonicalizeEmail`.
- `signup_ip_key varchar(64)`
- `signup_device_id uuid`
- `signup_bonus_withheld_reason varchar(16)`: `same_mailbox | device | address`. Null means eligible, which covers every existing account.

New indexes:
- `user_email_canonical_idx (email_canonical)`: not unique, because existing farmed accounts would violate it.
- `user_signup_ip_key_created_idx (signup_ip_key, created_at) WHERE signup_ip_key IS NOT NULL`
- `user_signup_device_created_idx (signup_device_id, created_at) WHERE signup_device_id IS NOT NULL`

The migration is hand-written, with a journal entry and the matching Drizzle schema in `server/db/schema.ts`.

## Changes

1. **`server/modules/auth/canonical-email.ts`** (new, pure) plus a unit test table (Gmail dots and plus, googlemail, Yandex aliases, mail.ru unchanged, uppercase).
2. **`server/modules/auth/signup-bonus-policy.ts`** (new). The constants, the `SignupSignals` type `{ ipKey: string | null; deviceId: string | null }`, and a pure `decideSignupBonus({ hasSameMailbox, hasDeviceAccount, eligibleAddressAccounts, isAddressCheckable })` returning `{ isWithheld, reason }`. Unit tested.
3. **`server/modules/users/queries/create-user.ts`**. `createUser` and `createUserWithDeferredWelcomeGrant` take `signals: SignupSignals` (`createUser`'s 5th argument). Inside the transaction `createAccount` takes the lock, runs the three count queries (a new `server/modules/users/queries/signup-bonus-signals.ts`), writes the four columns with the insert, skips the welcome grant when withheld, and logs `[signup] bonus`.
4. **`server/modules/auth/register-user.ts`**. `RegisterUserInput` gains `deviceId?: string | null`. It builds the signals (`toRateLimitIpKey`, proxy-address check) and passes them to `createUser`.
5. **Grants** in `server/modules/billing/balance.ts`. `grantEmailVerificationBonus`, `grantDeferredWelcomeBonus` and `grantQuizBonus` read `signup_bonus_withheld_reason` inside their locked transaction and return null (credit nothing) when it is set. So withheld behaves like "already paid", and `submitQuiz` still saves the answers.
6. **Device cookie**:
   - `proxy.ts`, `/register` branch: when absent, set `gipiti_did`, a random UUID, `httpOnly`, `secure` in prod, `sameSite: lax`, 400 days, path `/`. Sign-out does not touch it.
   - `app/(auth)/actions.ts#register` reads it, accepts a UUID only, and passes it on.
   - Cookie name and parser go in a new `lib/auth/device-cookie.ts`.
   - The API sign-up has no cookie, so its `deviceId` is null.
7. **What a withheld user sees**:
   - `GET /me` gains optional `signupBonuses: openEnum(["available", "withheld"])` (`server/api/v1/me/…` contract and mapper, then `pnpm api:spec`).
   - `/subscription`: no welcome line in `FreeSideCard`, no `RewardBanner` or `QuizRewardBanner` bonus offers. A small notice says new-user bonuses are not available for this account, with the support contact for anyone who thinks it is a mistake. Support can credit with `scripts/add-tokens.ts`.
   - `/subscription/verify-email` copy has no bonus amount.
   - Strings go in `messages/ru.json`.
8. **Mask the email** in `server/modules/email/send-verification-email.ts`: `j***@gmail.com`, via a new pure `maskEmail` in `server/modules/email/mask-email.ts` with a unit test.
9. **Docs**:
   - CLAUDE.md "Billing → Free start" (the rule and the columns) and "Moved so far": nothing moves.
   - The `normalizeEmail` comment points to `canonicalizeEmail`.
   - The `getClientIp` comment says it is now also used for the bonus decision, never for access.

## Characterization tests (deliberate change)

`tests/characterization/auth-actions.test.ts` pins `createUser` called with exactly 4 arguments. It will now get a 5th, `{ ipKey: "203.0.113.7", deviceId: null }`. Only those three `toHaveBeenCalledWith` assertions change. The PR says so and carries the `characterization-change` label (added after opening, per the CI-cancel memory). `grantEmailVerificationBonus(USER_ID)` and every outcome stay as pinned. The webhook, chat and payment characterization tests are untouched.

## Order of work

1. Migration, schema, `canonicalizeEmail`, policy plus unit tests.
2. Signal queries, `createAccount` decision and log, `registerUser`, both callers, characterization assertions.
3. The three grants.
4. Device cookie (proxy plus action).
5. `GET /me` field, `api:spec`, the page copy.
6. `maskEmail`.
7. Docs, `pnpm check`, integration tests.

## Risks

- **CGNAT**: a real third user on the same mobile address in one day loses the bonus, but keeps the account and sees a support path. 2 per 24 h keeps this rare at our sign-up volume.
- **Broken proxy secret**: every Russian visitor would share the proxy's address. This is handled by skipping the address check for `TRUSTED_PROXY_IPS`.
- **Evasion still possible**: incognito plus a new IP plus a new real mailbox. This raises the cost (Gmail needs a phone), it does not end farming. The `[signup] bonus` log shows what remains.
- **Backfill `UPDATE` touches every `User` row**: small table, under `lock_timeout`, so a blocked deploy retries.
- **Storing the address key** (an IP) on `User` is personal data, like the registration geo we already store.

## Verification

- `pnpm check` (typecheck, Biome, unit tests including the updated characterization asserts, build), and `pnpm check:characterization-diff` shows only the assertion change.
- `pnpm test:integration` on `gipiti_test`:
  - extend `server/modules/users/queries/__integration__/create-user.integration.test.ts`: the third address sign-up within 24 h is withheld; the same IPv6 /64 counts; a sign-up after the window is eligible; a device repeat and a dotted Gmail duplicate are withheld; a null address and the proxy address skip the address check; parallel sign-ups pay at most 2;
  - extend `deferred-welcome-grant` and `submit-quiz` integration tests and add an email-bonus case: a withheld account is credited nothing, the quiz answers are still saved;
  - the backfill: run the migration's `CASE` over sample rows and compare with `canonicalizeEmail`.
- Locally, against `pnpm dev`: register three accounts from one browser and confirm the 2nd is withheld (`device`); with the cookie cleared, the 3rd is withheld (`address`). Check the `[signup] bonus` lines and the `/subscription` notice.

## Departures from the plan

- The backfill parity test (`server/db/__integration__/email-canonical-backfill.integration.test.ts`) reads migration `0062` and runs its `UPDATE` statement, instead of a copy of the `CASE`; the migration's `UPDATE` only touches rows with `email_canonical IS NULL`.
- `/subscription` for a withheld account keeps the email `RewardBanner` in a no-bonus variant (confirming the email is still required) and adds a `BonusWithheldNotice` with a link to `/legal/support`; the welcome line and the quiz banner are hidden.
- `createUser` has 5 positional parameters (the characterization tests pin the order), with a `biome-ignore` for `useMaxParams`.
- Review fix: the advisory lock is taken on the mailbox (`signup-mail:<canonical>`) and the device (`signup-device:<id>`) as well as the address, always in that order, so parallel sign-ups sharing any one of them cannot all pass. The withheld notice on `/subscription` shows only while the email is not verified.
