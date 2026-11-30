# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

GIPITI — a Next.js 16 (App Router, Turbopack) AI chat app for the Russian market. Multi-provider LLMs (OpenAI, Google, Anthropic, xAI, DeepSeek, Perplexity, ByteDance, Kling, …) all reached through the Vercel AI Gateway, plus image/video generation, document-generation tools, web search, projects, and a public SEO marketing site. Billing is **pure pay-per-use**: users hold a money balance (RUB by default) that is charged per request. Stack: TypeScript, PostgreSQL + Drizzle ORM, NextAuth v5 beta, AI SDK v6, CloudPayments, Tavily, Resend.

## Development Commands

Standard scripts (dev, build, db:*, lint, format) are in `package.json`.

**After making changes, run `pnpm check` and fix everything it reports before calling the work done.** It runs typecheck, lint + formatting (Biome), and unit tests in parallel, then `next build` (skipped while the static checks fail). Passing steps print one line each and failing steps print their full output. It works in fresh worktrees without `.env` files: placeholder values cover the env vars the build needs, and it never touches the DB. Use `pnpm check:fast` (no build) for quick iterations, but finish with a full `pnpm check`. Formatting failures are fixed with `pnpm format`.

Non-obvious ones:

```bash
pnpm check                       # full 360° check: typecheck + lint/format + unit tests + build (~45s)
pnpm check:fast                  # same without the build (~12s)
pnpm typecheck                   # tsc --noEmit
pnpm build                       # NOTE: runs DB migrations first (tsx server/db/migrate), then next build
pnpm test:unit                   # Vitest; picks up **/__tests__/**/*.test.ts and tests/characterization/
pnpm test:integration            # Vitest against a real local Postgres (TEST_POSTGRES_URL); **/__integration__/**/*.test.ts
pnpm check:characterization-diff # fails if an existing characterization test changed beyond its import paths
pnpm api:spec                    # regenerate server/api/v1/openapi.snapshot.json from the v1 contract
pnpm vitest run lib/ai/__tests__/model-registry.test.ts   # single unit test file
pnpm test                        # Playwright E2E (starts `pnpm dev` via webServer)
pnpm exec playwright test tests/e2e/login.test.ts         # single E2E file
pnpm models:list                 # list AI Gateway models
pnpm prompts:sync                # sync prompt library from Google Sheet
npx tsx scripts/seed-subscriptions.ts   # seed Subscription catalog from lib/subscription/subscription-tiers.ts
npx tsx scripts/add-tokens.ts <userId> <amountMajor> [description]  # credit a user's top-up balance
```

CI (`.github/workflows/`) runs typecheck, lint, unit tests with coverage, the characterization diff guard, integration tests, the API breaking-change check (`api-breaking`), and Playwright.

### Test layers

- **Unit** (`**/__tests__/`): everything external mocked with `vi.mock`. Always mock by `@/` path, never by a relative one: a relative mock silently stops applying when a file moves.
- **Characterization** (`tests/characterization/`): pin the current behaviour of the money and auth entry points while code moves. They import the code under test only through `tests/characterization/targets/`. An existing test may change only in its import / `vi.mock` paths (`pnpm check:characterization-diff`, enforced in CI). A PR that changes pinned behaviour on purpose says so in its body and carries the `characterization-change` label.
- **Integration** (`**/__integration__/`, `pnpm test:integration`): real Postgres, no module-path mocks; outbound HTTP is stubbed with `vi.spyOn(globalThis, "fetch")`. Not part of `pnpm check`. `TEST_POSTGRES_URL` must be a local database whose name ends in `_test` (the tests truncate tables); it is created and migrated on the first run. Helpers live in `tests/integration/`.

### Moving files

Server code is moving to `server/` in steps (roadmap in `docs/plans/`). A move PR is `git mv` plus a scripted rewrite, with no logic edits:

```bash
pnpm exec tsx scripts/codemods/rewrite-imports.ts moves.json --dry-run   # before the move: what would change
git mv …                                                                 # the move itself
pnpm exec tsx scripts/codemods/rewrite-imports.ts moves.json             # every import, export and vi.mock specifier
pnpm format
```

`moves.json` maps old paths to new ones (files or folders). A folder entry counts as moved only when the old folder is gone: after moving its files one by one, remove the empty folder, or the codemod refuses to run. The codemod covers `*.ts` and `*.tsx` only: paths in `package.json` scripts, configs and docs are changed by hand. Imports in `tests/characterization/` are deliberately not sorted by Biome, so that a move changes nothing there but the specifiers.

Moved so far: the database layer is `server/db/` (connection, schema, migrations, `migrate.ts`); the Redis client is `server/integrations/redis/client.ts`; rate limits, the client IP and `handleRouteError` are in `server/http/`; flags are `server/flags.ts`; the cron guard is `server/cron/`; the env booleans (`isProductionEnvironment`, …) are `server/env.ts`. The auth module is `server/modules/auth/` (NextAuth as `next-auth.ts` and `next-auth.config.ts`, email normalisation, reset tokens, the disposable-domain list, registration geo); the user queries are `server/modules/users/queries/`; the email senders and templates are `server/modules/email/`; the Resend client is `server/integrations/resend/`. The prompt queries, the prompt sync (`prompt-seed`, `prompt-sheet`, `prompt-sync`) and the quiz queries and registry are `server/modules/prompts/` and `server/modules/quiz/`; `lib/prompts/prompt-meta.ts` and `lib/quiz/types.ts` stay in `lib/` because client code imports them. The chat queries, `delete-trailing-messages` and `to-ui-messages` are in `server/modules/chat/` (`lib/chat/input-draft.ts` stays in `lib/` because client code imports it). The project queries are `server/modules/projects/queries/`, and the attachment fetch policy (`attachment-fetch-policy.ts`) is `server/modules/uploads/` (`lib/attachments/attachment-limits.ts` and `attachment-display.ts` stay in `lib/` because client code imports them). The billing code is `server/modules/billing/` (balance, charges, refunds, FX, spend, turn slots; the transaction queries are `queries/transactions.ts`) and the subscription code is `server/modules/subscription/` (`billing-periods/`, `queries/`, resume, period-end action); `lib/billing/{money,constants}.ts`, `lib/subscription/{cancellation-reasons,subscription-tiers}.ts` stay in `lib/` because client code imports them (`subscription-tiers.ts` is seed data that `app/(auth)/manage-subscription/utils/payment-utils.ts` still imports; it moves when that import is gone). The CloudPayments client (`cloudpayments.ts`, `cloudpayments-config.ts`, `cloudpayments-types.ts`) is `server/integrations/cloudpayments/` and the webhook handlers, signature check and recurrent normaliser are `server/webhooks/cloudpayments/`; the route stays `app/api/webhooks/cloudpayments/route.ts`, and `lib/payments/cloudpayments-widget.ts` stays in `lib/` because client code imports it. `recordUserActivity` is `server/http/record-user-activity.ts`: it calls `after()` from `next/server`, which `server/modules/` may not import. The other queries (`activity`, `document`) are still in `lib/db/query/` and move later, each with its domain. Still in `lib/` because client code imports them: `lib/auth/safe-redirect-path.ts`, `lib/utm/constants.ts`, `lib/validation/password.ts`.

Legacy routes and server actions stay alive for browser tabs opened before a deploy. Once the web has switched away from one, it calls `recordLegacyHit(name)` (`server/http/legacy-hit.ts`), which upserts a per-UTC-day counter in the `LegacyHit` table inside `after()` and never throws. Call it once a session is found, so anonymous requests (scanners) are not counted. Name it `"<METHOD> <path>"` for a route (`"GET /api/prompts"`) and `"action <name>"` for a server action. A legacy route may be deleted when its name has no hits for 14 days.

Code under `server/modules/` may not import `next` (`next/headers`, `next/server`, …), `@orpc/*` or `server/api/` (`tests/architecture`). `next-auth` is allowed.

## Architecture Overview

### Route groups

- `app/(chat)` — the authenticated app (chat, projects, prompt library) and its APIs under `app/(chat)/api/*`
- `app/(auth)` — login/register/reset pages and their server actions, the NextAuth route (the config itself is `server/modules/auth/next-auth.ts`), manage-subscription + payment hook
- `app/(marketing)` — public landing, `/models` catalog + per-model landings (data in `lib/marketing/`), blog (`content/blog/*.md`)
- `app/subscription` — balance/usage dashboard, email verification
- `app/api` — cron, webhooks (CloudPayments, Resend), payment/top-up intents, health, log, agent-markdown
- `proxy.ts` — Next 16's middleware: redirects for `PROTECTED_ROUTE_PATTERNS` (new authenticated pages must be added there; everything else falls through so unknown paths 404), signup gating via the `isSignupEnabled` flag, `Accept: text/markdown` rewrites

### AI integration

- Model registry: `lib/ai/models.ts` — every model's capabilities (attachments, `pdfAttachments`, `toolCalling`, thinking config, image/video gen configs, `isVisibleInUI`) plus helpers (`isImageGenerationModel`, `isVideoGenerationModel`, `supportsToolCalling`, gateway-id maps…). UI visibility list in `lib/ai/entitlements.ts`. `lib/ai/__tests__/model-registry.test.ts` guards registry consistency.
- Providers: `lib/ai/providers.ts`; system prompts: `lib/ai/prompts.ts`; tools: `lib/ai/tools/` (web search, URL extract, calculator, generateImage, generatePdf/Docx/Markdown/Txt/Csv).
- Recipes for adding a model, a tool, or changing the DB schema: `repo-recipes` skill (`.claude/skills/repo-recipes/SKILL.md`).

### Chat request flow (`POST /api/chat`, `app/(chat)/api/chat/route.ts`, 800s max)

The route is a thin orchestrator; logic lives in `app/(chat)/api/chat/_lib/`:
1. `parse-request.ts` validates the body (`schema.ts`)
2. `prepare-chat-turn.ts` builds a `ChatTurnContext` and saves the user message (`Message_v2`)
3. `enforce-balance.ts` — if no spendable balance, persists a localized assistant notice and returns `quota_exceeded:chat`
4. `resolve-mode.ts` picks a handler from `handlers/`: `text-chat.ts` (`streamText` + tools, `stopWhen: stepCountIs(stepLimit)`), `image-generation.ts` (dedicated/multimodal image models, provider adapters in `image/`), `video-generation.ts`
5. Handlers charge cost after inference via `charge.ts` → `server/modules/billing/balance.ts#chargeUsage`; `usage.ts` computes USD cost (TokenLens catalog + merged tool costs such as in-chat image generation)
6. `persist-assistant-turn.ts` saves the assistant message on stream finish
7. Stream is wrapped with `resumable-stream` when Redis is configured; `GET /api/chat/[id]/stream` resumes, falling back to a 15s DB replay

### Billing (`server/modules/billing/`, `server/modules/subscription/`)

- `Balance` row per user with two pools — `subscription` and `topup` — in minor units of the user's currency. `chargeUsage` converts provider USD cost × `USAGE_MARKUP` via the cached FX rate (`fx.ts`, refreshed hourly by cron), drains the subscription pool first, floors at zero, writes a `Transaction` row.
- Subscription catalog lives in the DB (`Subscription` + `SubscriptionPrice`); `lib/subscription/subscription-tiers.ts` is **seed-only** — runtime reads via `server/modules/billing/subscriptions.ts`.
- Free start = welcome grant + email-confirm bonus + onboarding-quiz bonus (constants in `lib/billing/constants.ts`). A website sign-up gets the welcome grant in the transaction that creates the account (`createUser`). A sign-up through the API (`POST /api/v1/auth/register`, `User.signup_platform` set) gets it only when the email is verified, in one transaction with the verification (`markVerifiedAndGrantDeferredWelcome`, `grantDeferredWelcomeBonus`): the JSON endpoint is easy to script and must not pay before a mailbox is proven to be read. The quiz bonus is granted in one transaction with saving the answers (`submitQuiz`, `server/modules/quiz/`), so a failed grant leaves no answers and a retry pays.
- Web search is billed per call (`SEARCH_COST_USD`), not quota-counted.
- A card charge is not `Transaction.amount` for a subscription row (that is the pool-reset delta): `chargedMinorOf` in `server/modules/billing/payment-history.ts` derives it, and the legacy `getCardPayments` and the v1 payments list both use it. `getActiveUserSubscription` (`server/modules/subscription/queries/`) requires `status = 'active'` and a period end in the future; `getActiveStatusSubscription` (`server/modules/billing/subscriptions.ts`) checks `status = 'active'` only.

### Authentication

- NextAuth v5 Credentials (email/password), bcrypt-ts, dummy-password compare to prevent user enumeration; emails normalized (`server/modules/auth/normalize-email.ts`), unique on `lower(email)`. `auth`, `signIn` and `signOut` come from `@/server/modules/auth/next-auth`.
- JWT callbacks add `id`, `type`, `emailVerified`, `hasActiveSubscription`, `isTester` — these are **login-time snapshots**; read the DB for runtime tier decisions.
- Registration → 6-digit email verification code via Resend; signup can be disabled by the `isSignupEnabled` Vercel Flag (`server/flags.ts`).
- A verification code is checked only against the account with the submitted email and dies after 5 checks (`server/modules/users/queries/take-verification-attempt.ts`); a new code resets the counter.
- Rate limits are in `server/http/rate-limit.ts` (Upstash). The auth limiters (password reset, code resend, code check, login, sign-up) refuse the request in production when Upstash cannot be checked; chat and payment status let it through. The login and sign-up limits apply only when `VERCEL_ENV` is `production` or `preview`, because the e2e suite signs in with wrong passwords on purpose. Login limits live in `authorize` (`server/modules/auth/next-auth.ts`).
- **Ending sessions.** `User.token_version` is the one number that ends every session of an account. The web cookie carries it as the `ver` claim (a cookie without it counts as 0) and each API access token as `ver`; the `jwt` callback, `proxy.ts` and `resolveBearerSession` refuse a session whose number is not the account's. A password reset and `POST /auth/logout-all` raise it. The current number is cached in Redis (`server/modules/auth/token-version.ts`: `tv:<userId>`, written through on a bump, 10-minute expiry; a new session always reads the database). `auth()` in a page cannot delete a cookie, so `proxy.ts` deletes a stale one, or the visitor would loop between `/login` and `/chat`.
- **API sessions** (`server/modules/auth/sessions.ts`, tables `AuthSession` and `RefreshToken`): a 15-minute access token (JWS HS256, `server/modules/auth/access-token.ts`, secret `API_TOKEN_SECRET`, never `AUTH_SECRET`) and a refresh token stored as its SHA-256, replaced on every use. A used refresh token presented again within 30 seconds gets a sibling pair (twice at most); later it revokes the session. The session row is read on every bearer request, so a logout takes effect at once. A session, web or API, is stamped with the token version that was read **together with the password hash that was checked** (`Account.tokenVersion`), and `createAuthSession` opens one only under a lock on the account's row and only if the version is still that one: a sign-in in flight during a password reset must not outlive the reset. An account keeps at most 20 live API sessions; the one unused the longest is deleted. The numbers are in `server/modules/auth/session-policy.ts`.
- The rules of sign-in, sign-up, verification and password reset live in services in `server/modules/auth/` (`authenticateCredentials`, `registerUser`, …), which return a result union and never read `headers()` or `cookies()` (`changePassword` and the session functions in `sessions.ts` are API-only so far). The server actions in `app/(auth)/actions.ts` and the `/api/v1/auth` routers are their two callers; change a rule in the service.
- Sign-up refuses throwaway mailboxes (`server/modules/auth/disposable-email-domains.json`, a vendored list; delete a line to allow a domain).

### Client state

Chat layout providers: `SessionProvider → DataStreamProvider → ModelProvider → ProjectProvider → WebSearchProvider → SidebarProvider`. Model/thinking/media settings and project selection persist in cookies (update through server actions in `app/(chat)/actions.ts`). `DataStreamProvider` pipes `useChat()` stream parts so `useAutoResume()` can resume after reload. Data fetching uses SWR.

### Web API client (`client/shared/api/`)

- The web calls v1 through `api` from `client/shared/api/orpc-client.ts` (`OpenAPILink` over the v1 contract, same-origin, no response validation, base URL read at call time so it is safe to import in a client component rendered on the server).
- A failed call is handled through `client/shared/api/errors.ts`: `isApiError`, `getApiErrorCode`, `getApiErrorReason`, and `getApiErrorMessageKey` (a key of the `errors` namespace under `api.*` in `messages/ru.errors.json`, for a toast). Codes are an open set; an unknown one maps to `api.unknown`, a failed `fetch` to `api.network`.
- `client/shared/api/contract.ts` is the only file in `client/` that may import `server/`. `types.ts` infers wire types from the contract (`PromptDto`), `swr-keys.ts` holds the SWR keys of the v1 reads.
- The first screens on v1: the prompt library (`components/prompt-library/`, reads `GET /prompts` and `GET /me/favorite-prompts`, toggles with `PUT`/`DELETE /me/favorite-prompts/{promptId}`) and the quiz banner on `/subscription` (`PUT /me/quizzes/{quizKey}`; the page picks its own text for `email_not_verified`). Their legacy routes (`GET /api/prompts`, `POST`/`DELETE /api/prompts/favorite`, `POST /api/quiz/[key]`) stay for old tabs and call `recordLegacyHit`; `GET /api/quiz/[key]` was never called by the web and counts hits too, in case an old client uses it.
- The chat screens are on v1 too, except sending a turn (`POST /api/chat`, its stream, stop and resume stay on their legacy routes). The sidebar history reads `GET /chats?limit&cursor` through `useSWRInfinite` (`components/use-chat-history.ts`; the page-key loader is `getChatHistoryKey` in `swr-keys.ts`, and every `mutate` of the whole history, such as `components/chat.tsx` after a turn, uses `unstable_serialize(getChatHistoryKey)`). It deletes one chat with `DELETE /chats/{chatId}` (optimistic, rolled back with a toast on failure, a 404 counts as done) and all of them with `DELETE /chats?confirm=true` (`components/use-delete-all-chats.ts`). The votes of a chat are read with `GET /chats/{chatId}/votes` (key `getChatVotesKey`) and written with `PUT /chats/{chatId}/messages/{messageId}/vote` (`components/use-message-vote.ts`); the message editor drops the edited message and the later ones with `DELETE /chats/{chatId}/messages?fromMessageId=`. Components take the wire types `ChatDto` and `VoteDto`, never the `Chat` and `Vote` rows. Pure cache updaters: `components/chat-history-cache.ts`. The legacy entry points (`GET`/`DELETE /api/history`, `DELETE /api/chat`, `GET`/`PATCH /api/vote`, the server action `deleteTrailingMessages`) stay for old tabs and call `recordLegacyHit`.
- The billing screens are on v1 for reads; money mutations (top-up, payment intents, cancel, resume, `app/(auth)/manage-subscription/**`) stay on their legacy routes until step 5e. The composer's spend banner (`hooks/use-spend-banner.ts`) and the usage summary (`components/token-usage-summary.tsx`) read `GET /me/billing/balance` through `hooks/use-billing-balance.ts` under one key, `BILLING_BALANCE_SWR_KEY`, so one request serves both and `components/chat.tsx` revalidates that key after a turn. The usage table (`components/token-history-table.tsx`) reads `GET /me/billing/transactions?limit&cursor` behind its old pager: `components/token-history-pager.ts` keeps a stack of cursors (the first page has none, "next" pushes `nextCursor`, "previous" pops), and `totalCount` gives the "of N". A cursor is a position, so rows that arrive while the user is on page 3 never shift pages 2 and 3 (they show on page 1 the next time the stack is empty; only the "from-to" numbers, which count from the page index, drift). Components take `TransactionDto` and friends from `types.ts` and format the `{ amountMinor, currencyCode }` themselves with `formatCurrency` (without an exponent, as before: no endpoint gives a client the currency's minor-unit exponent, so a currency whose exponent is not 2 would render wrongly here, as it always did). The legacy `GET /api/usage` and `GET /api/transactions` stay for old tabs and call `recordLegacyHit`.
- The first users of `createServerCaller()` are `app/subscription/page.tsx` (`me.billing.balance.get`, `me.subscription.get`, `me.billing.spendHistory.get`, `me.get` in one `Promise.all`, through `app/subscription/_lib/load-balance-page-data.ts`) and `app/subscription/manage/page.tsx` (`me.subscription.get`, `me.billing.balance.get`, `me.billing.payments.list`, through `load-manage-page-data.ts`). The page keeps its own `auth()` gate and `redirect("/login")`; `withLoginRedirect` (`app/subscription/_lib/`) turns a 401 from the caller (a session that stopped counting after `auth()` passed) into the same redirect and rethrows everything else. The pages use `state` of `GET /me/subscription` and `nextPayment`, and do not derive them again; `deriveBalanceViewState` still layers the balance on top (the `low` and `free_*` states are not in the DTO), and `getMinorUnits` is still read directly to format amounts. The plan card takes the top-up minimum from `GET /me` (`topup.min`) and shows no top-up button when it is null. `GET /me/billing/payments` lists only real card charges, so the manage page's payment history no longer shows the zero renewal that ending a subscription writes.

### API v1 (`server/api/`, served at `/api/v1/*`)

The REST API for first-party clients, built with oRPC, contract first. Live so far: `GET /config`, `/models`, `/plans`, `/me`, `/openapi.json`; `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`; `GET /auth/sessions`, `DELETE /auth/sessions/{sessionId}`; `POST /auth/email-verification/{send,verify}`; `POST /auth/password/{forgot,reset,change}`; `GET /prompts`; `GET /me/favorite-prompts` (active prompts only), `PUT`/`DELETE /me/favorite-prompts/{promptId}`; `GET`/`PUT /me/quizzes/{quizKey}`; `GET /chats?limit&cursor` (newest first, a page `{ items, nextCursor }`), `GET`/`DELETE /chats/{chatId}`, `DELETE /chats?confirm=true`, `GET /chats/{chatId}/votes`, `PUT /chats/{chatId}/messages/{messageId}/vote`, `DELETE /chats/{chatId}/messages?fromMessageId=` (that message and every later one); `GET`/`POST /projects` (the whole list as `{ items }`, most recently changed first; `POST` answers 201, or 409 `project_limit_reached` with `data.limit` at 100 projects per user, `MAX_PROJECTS_PER_USER`; the legacy route is uncapped), `GET`/`PATCH`/`DELETE /projects/{projectId}` (`PATCH` takes any subset, `null` clears `description` and `swatch`, `isDefault: true` moves the default in one transaction). Uploads and project files: `POST /uploads`, `POST /uploads/{uploadId}/complete`, `GET`/`POST /projects/{projectId}/files`, `DELETE /projects/{projectId}/files/{fileId}` (the upload flow is below). Billing reads, all `GET`, all the caller's own data: `/me/billing/balance`, `/me/billing/transactions?limit&cursor` (newest first, `{ items, nextCursor, totalCount }`), `/me/billing/spend-history?limit` (not paged: an aggregate over the latest 500 usage debits), `/me/billing/payments?limit&cursor` (card charges), `/me/subscription` (`state` is the website's derived `active | cancelled | past_due | none`, beside the stored `status`). `GET /me` also carries `topup: { min, max } | null`, the top-up bounds (null for a balance not in RUB). A chat or project that is missing or another user's is 404 on all of them. The two DELETE routes that take a query declare `inputStructure: "detailed"` (`{ params, query }`): oRPC's default reads a DELETE's non-path input from the body.

- **Uploads** (`server/modules/uploads/`, `server/integrations/blob/`). A file goes from the client straight to the Blob store, never through the API. `POST /uploads` `{ purpose: "chat_attachment" | "project_file", filename, sizeBytes, mediaType? }` checks the file against the purpose's policy (`upload-policy.ts`: 10 MB for a chat attachment, 25 MB for a project file; `sizeBytes: 0` is 400 `empty_file`; binary types by the declared type, text files by extension, as the legacy routes do; no declared type, or `application/octet-stream`, falls back to a known binary extension; a name without an extension gets the one of its type), refuses with a plain 429 at 20 uploads still waiting for their bytes (`MAX_PENDING_UPLOADS_PER_USER`, counted over the completion window) or 60 starts in 10 minutes (`checkUploadStartRateLimit`, fail-open), inserts an `Upload` row (`pending`) and answers with the request to make, `upload: { method, url, headers }`, built by `signClientUpload` (`integrations/blob/client-upload.ts`: token signed for one pathname, one media type, the size cap and `validUntil` 15 minutes, `addRandomSuffix: false`, plus the private `x-api-version: 7` header, which therefore changes on the server and needs no app release). The pathname is `u/<userId>/<uploadId>/<ascii-safe name>` (`upload-pathname.ts`; the name the user sees is kept in the row) and the store lets a pathname be written once. After the client's `PUT`, `POST /uploads/{uploadId}/complete` (`completeUpload`) holds **no transaction and no lock**: it reads the row; a `ready` row answers from the row, a `rejected` one refuses again, a `pending` one older than `UPLOAD_COMPLETION_WINDOW_MS` (45 minutes, `upload-windows.ts`) is 404; otherwise one `head` of the public URL the signed pathname gets finds the blob (a blob under a random suffix has another URL and is simply not found; `head().pathname` is never trusted), size and type are rechecked from the store (a violation deletes the upload's folder, then `UPDATE … WHERE status = 'pending'` marks the row `rejected`), and for a chat text attachment the bytes are re-encoded to UTF-8 under a **new** pathname `u/<userId>/<uploadId>/normalized/<name>` (the store's URLs are cached for a year). The original is **never deleted**: while it exists the store refuses a second `PUT` to its pathname, and the client's token may still be valid. The outcome is one conditional `UPDATE … WHERE id AND user_id AND status = 'pending' RETURNING`; the call that loses re-reads the row and answers from it, so two calls at once end with one `ready` row and one answer (every store step is idempotent; a refused `put` means the copy may already be there and is found with `head`). The token's expiry is not checked at `complete`: a client whose answer was lost retries after it, and the blob is the fact. An absent blob is 409 `upload_not_found`; a store failure is 502 `UPSTREAM_ERROR` with nothing written, so a retry works. The whole call stays under 60 s (head 5 s, download 15 s, put 20 s, fallback head 5 s; every store call carries an `AbortSignal` because the SDK retries for minutes otherwise). `POST /projects/{projectId}/files` `{ uploadId }` makes a `ProjectFile` from the caller's `ready` upload made for `project_file`, in a transaction that also sets `Upload.attached_at`: an upload becomes a file once, so a replay into the same project returns the same row, but an upload whose file was deleted (by a legacy route, or with its project) is 409 `upload_not_found`. Deleting a file through v1 removes the row and its upload row and then deletes the blob best-effort, as the legacy route does. The store's public host is defined once, in `integrations/blob/blob-config.ts`, and the attachment fetch policy uses it. Integration tests run the real SDK against a local fake of the store's API (`server/modules/uploads/__integration__/fake-blob-store.ts`, reached through `VERCEL_BLOB_API_URL`), because the SDK uses undici's own `fetch`, which `vi.spyOn(globalThis, "fetch")` cannot see; only the read of a public blob URL is stubbed on the global `fetch`.
- `server/api/v1/<resource>/contract.ts` declares the route and its shapes (`oc` from `@orpc/contract`, schemas in `v1/_schemas/`, `zod/v4`); `router.ts` implements it with `v1` from `v1/implementer.ts`; `v1/contract.ts` and `v1/router.ts` aggregate. Contract files import only `zod`, `@orpc/contract` and other contract files (enforced by `tests/architecture`).
- Every procedure states who may call it with `spec: callerAccess("required" | "optional" | "none")` in its `.route({...})` (`server/api/_kit/caller-access.ts`): `required` for a router that uses `requireAuth`, `optional` for `withPrincipal`, `none` for neither. The generator writes it as the operation's `security`, so a change in who may call an endpoint changes the snapshot. Two tests guard it: `openapi-snapshot.test.ts` fails for an operation without a `security` array, and `caller-access-http.test.ts` sends two requests to every operation (anonymous, and with a bad bearer token) and fails when the router's behaviour does not match the declared level: `required` answers the first with 401 `not_authenticated`, `required` and `optional` answer the second with 401 `invalid_token`, `none` answers neither; a 400 or 404 fails too. Input is validated before the auth middleware, so an operation that takes a body needs a valid one in that test's table.
- `server/api/_kit/`: `create-handler.ts` (oRPC → the Next catch-all `app/api/v1/[[...rest]]/route.ts`, writes the 404 itself), `middleware.ts` (`handleErrors` on every procedure, `withPrincipal`, `requireAuth`), `guards/principal.ts` (who is calling) and `guards/csrf.ts`, `errors.ts` (the one table from `ChatSDKError` to wire errors), `open-enum.ts`, `server-caller.ts`.
- `createServerCaller()` (`server/api/_kit/server-caller.ts`) is a typed, READ-ONLY client of the v1 router that runs in-process, for server components (`await createServerCaller().projects.list()`); the balance and manage pages under `app/subscription/` are its first users (below). It acts as the current cookie session's user (`auth()` reads Next's request scope), with no same-origin check and no client IP, so `handleErrors` refuses every procedure whose route method is not `GET`/`HEAD` on that transport (a logged 500, a programming error; the type still lists every procedure because oRPC's contract type does not carry the method). It never accepts a bearer token (`resolvePrincipal` ignores `Authorization` for `transport: "in-process"`), and an anonymous call fails with the same 401 `not_authenticated` as over HTTP. Next's control-flow errors pass through `handleErrors` (`unstable_rethrow`). `tests/architecture` forbids a route handler or a `"use server"` module from reaching it, directly or through any chain of value imports (so a loader such as `app/subscription/_lib/load-balance-page-data.ts` may be imported only by pages and layouts); web mutations go through the browser's HTTP client.
- `server/api/_kit/pagination.ts` (contract zone, `zod` only) is cursor pagination: `pageQuerySchema` (`limit` 1..100, default 20, read from one to three decimal digits only (`1e1`, `0x10`, ` 5`, `limit[]=5` are 400) while the spec stays `integer`; optional `cursor`), `pageOutputSchema(item)` (`{ items, nextCursor: string | null }`) and `encodeCursor`/`decodeCursor`. The cursor is opaque (base64url of `(createdAt, id)`, `createdAt` as `to_char(..., 'YYYY-MM-DD HH24:MI:SS.US')` text, microseconds kept and independent of the session's `DateStyle`, never a JS `Date`) and only a position: a service never looks it up as a row and always filters by the caller. `decodeCursor` never throws; the router answers `invalid` with 400 `data.reason: invalid_cursor`. A plain validation 400 is not declared per operation (no existing operation does); declare `BAD_REQUEST` (`badRequestError` or one with a `data.reason`) only where the contract names it. Use it only for lists that can grow without bound (chats, later transactions and card payments); every other list returns `{ items }` whole.
- Every error is `{ defined, code, status, message, data? }` with the matching HTTP status. Money is `{ amountMinor, currencyCode }`. A response field whose values may grow is `openEnum(...)`, never `z.enum`: generated native clients cannot decode an unknown enum value.
- Auth: an access token (`Authorization: Bearer …`) or the session cookie. A request with an `Authorization` header is judged by that header alone: a bad token is 401 (`data.reason: invalid_token`), never a fallback to the cookie. A cookie caller on a method other than GET/HEAD must show the request comes from a page of this site (`Sec-Fetch-Site: same-origin`, or an `Origin` of the same host), otherwise 403; the check is inside `withPrincipal`/`requireAuth`, so a procedure cannot forget it, and bearer callers skip it. A procedure that identifies nobody (`/config`, `/models`, `/openapi.json`, `/auth/login`, `/auth/refresh`) reads no credentials at all, so a client with a stale token can still fetch its config. `server/` may not import `app/`; the cookie session is read through `server/modules/auth/cookie-session.ts`.
- A 401 of the auth endpoints says why in `data.reason` (`invalid_credentials`, `refresh_invalid`, `refresh_expired`, `session_revoked`, `refresh_reused`, `bearer_required`, …). Add a reason to `KNOWN_UNAUTHORIZED_REASONS` in `v1/_schemas/auth.ts`; it is an open enum.
- After changing a contract run `pnpm api:spec`; it rewrites `server/api/v1/openapi.snapshot.json`, and a unit test fails while the file is out of date.
- An endpoint may only grow once a shipped client calls it (the web counts). CI job `api-breaking` runs `oasdiff breaking` on the base branch's snapshot against the PR's and fails on an error or a warning. A PR that changes an endpoint no client calls yet names it in its body and carries the label `api-unreleased-change`: the findings are still printed, but they do not fail the job. The job sees only what the spec says: it cannot see a default applied in a handler or an ordering, so a contract or router change still needs a reviewer's eye.
- Verified facts about the oRPC version in use (error encoding, routing next to raw route files, what the generator emits): `docs/plans/orpc-v1-roadmap/spike-findings.md`. orpc.dev documents 2.0; read the installed type declarations instead.

### Errors

`ChatSDKError` (`lib/errors.ts`) with codes `"{type}:{surface}"` (e.g. `quota_exceeded:chat`, `unauthorized:api`); `.toResponse()` maps to HTTP status. Database errors are logged, not exposed.

### Payments (CloudPayments)

- Webhook `/api/webhooks/cloudpayments/` (HMAC-SHA256 validated): check, pay, fail, recurrent, cancel, refund. Branches on `data.kind` (`subscription` vs `topup`); top-up crediting is idempotent per intent. Refunds (`server/modules/billing/refund.ts`) debit the pool the original payment credited (floored at zero), idempotent per refund id; a fully refunded subscription is cancelled immediately.
- `PaymentIntent` table, 30-minute expiry. Client widget flow in `app/(auth)/manage-subscription/hooks/use-payment.ts`.
- Docs links + key files: `.cursor/rules/cloudpayments.mdc`, `cloudpayments-documentation.en.md`.

### Agent Discovery

Machine-readable surface for AI agents, all under `lib/agent-discovery/` — see `docs/agent-discovery.md` for the full map and for what is deliberately *not* published.

- `Link` headers (RFC 8288) on every HTML page, configured in `next.config.ts`
- `/.well-known/api-catalog` (RFC 9727) + `/openapi.json` — the public API surface only (`/api/health`); the session-authenticated chat APIs are intentionally undocumented
- `/.well-known/agent-skills/index.json` + `SKILL.md` documents, digests computed from the served bytes
- `/robots.txt` is a route handler (not `app/robots.ts`) so it can carry `Content-Signal` directives
- **Markdown negotiation**: `Accept: text/markdown` on a public page is rewritten by `proxy.ts` to `/api/agent-markdown/*` (rewrites drop query params — encode state in the path). Markdown is generated from the same modules the React pages render, so the two views cannot drift
- **WebMCP**: read-only catalog/pricing tools registered from the marketing layout, feature-detected

### Cron jobs (`app/api/cron/`, scheduled in `vercel.json`)

All require `Authorization: Bearer ${CRON_SECRET}`: `reset-quotas` (every 10 minutes; renew billing periods / reset subscription pool), `cleanup-cancelled` (every 10 minutes), `refresh-fx-rates` (hourly, at :00), `cleanup-payment-intents` (hourly, at :15). The last one marks overdue pending intents `expired` and deletes intents older than 30 days only when they have no `externalTransactionId` and are `failed`, or `expired` with no `failureReason`. It also deletes API sessions a week past their absolute end and refresh tokens a week past their expiry. It also deletes unfinished uploads together with their blobs (`cleanupStaleUploads`): a `pending` one an hour after it was made (the token lives 15 minutes and `complete` accepts it for 45; the plan said a day, shortened because uploads are capped at 20 pending per user), a `rejected` one after a day. It takes batches of 200 for about 30 s; each row is handled under its own row lock, and a store failure skips the row for the next run; a `ready` upload is never deleted there. Succeeded intents are never deleted: the refund webhook finds the payment through them.

## Conventions

### Linting and formatting (ultracite / Biome — `.cursor/rules/ultracite.mdc`)
- `pnpm lint` to check, `pnpm format` to fix
- `type`, not `interface` (`useConsistentTypeDefinitions`); no enums; `import type`
- No `any` (use `biome-ignore` with a reason when unavoidable); no bare `public` on class members
- No `console.log` in client code (client logging goes through `/api/log`)
- React: no index keys, functional components; Next.js: `<Image>` not `<img>`, semantic HTML/ARIA
- Named exports, components < 200 lines, business logic in `lib/` not components

### Plans (`docs/plans/`)
- For any task that touches more than 2 files, start with a plan (plan mode).
- A plan must cover: goal, files that change, order of work, risks, and verification (which tests / commands). Start it with a `# <Title>` heading — the filename slug comes from it.
- Approved plans are saved automatically by a `PostToolUse` hook on `ExitPlanMode` (`.claude/settings.json` → `scripts/hooks/save-plan.ts`) to `docs/plans/YYYY-MM-DD-<slug>.md`; the hook reports the path back. Don't save a second copy.
- If a plan was agreed in chat without plan mode (no hook fired), save it there yourself before any code changes, same format.
- If the implementation departs from the plan, update the plan file in the same commit. When the work is done, set `status: done` in its frontmatter.

### i18n
- No next-intl — a small in-house shim in `lib/i18n/translate.ts` exposes `useTranslations(ns)` / `await getTranslations(ns)` with the same shape.
- Russian only: strings in `messages/ru.json`; the `errors` namespace lives in `messages/ru.errors.json` (loaded separately by root error boundaries).
- Never hardcode UI strings.

## Environment Variables

See `.env.example` (`AUTH_SECRET`, `AI_GATEWAY_API_KEY`, `BLOB_READ_WRITE_TOKEN`, `POSTGRES_URL`, `REDIS_URL`, Resend vars, `NEXT_PUBLIC_APP_URL`, `FLAGS`/`FLAGS_SECRET`, `TAVILY_API_KEY`, `PROMPTS_SHEET_*`, `BLOG_PREVIEW_KEY`). `API_TOKEN_SECRET` (at least 32 characters; optional `API_TOKEN_SECRET_PREVIOUS` while rotating) signs API access tokens: outside production a built-in development value is used when it is unset, in production the token endpoints and bearer requests answer 500 without it while the website keeps working. Also needed but missing from the example: `CLOUDPAYMENTS_PUBLIC_ID`, `CLOUDPAYMENTS_API_SECRET`, `CRON_SECRET`. Redis (`server/integrations/redis/client.ts`) accepts either `REDIS_URL` (+`REDIS_TOKEN`) or Upstash `KV_REST_API_URL` + `KV_REST_API_TOKEN`; without it resumable streams are disabled.

## Common Gotchas

1. **Message schema**: use `Message_v2` / `Vote_v2`, not the deprecated tables. `Vote_v2` PK is (chatId, messageId); `Document` PK is (id, createdAt).
2. **Document table** only stores generated tool output (`kind` = image | video | pdf | docx | markdown | txt | csv). `kind` is a TS-only varchar enum — adding a kind needs no migration.
3. **Migrations**: SQL files in `server/db/migrations/`, applied by `pnpm db:migrate`. `pnpm db:generate` is currently broken (drizzle-kit 0.25 vs drizzle-orm 0.45) — hand-write migrations + journal entries. Drizzle puts Postgres SQLSTATE on `error.cause` (see `server/db/unique-violation.ts`).
4. **Gate before inference, charge after**: balance is checked before calling the model; cost is charged afterwards. A billing failure must never break the stream (`chargeUsageSafe`).
5. **Gateway provider metadata**: Google models report under `providerMetadata.vertex`, not `google`. The gateway silently drops unknown image/video params — verify a new param actually changes output.
6. **Reasoning**: some models need `extractReasoningMiddleware` for `<think>` tags — check `usesReasoningTagMiddleware()` in `models.ts`; native-reasoning models must not be wrapped.
7. **Text attachments**: `.md`/`.txt`/`.csv`/`.tsv`/code uploads are validated by extension (browser MIME is unreliable), normalised to UTF-8 on upload (BOM stripped, Windows-1251 re-encoded), and inlined as text for the model by `lib/ai/text-attachments.ts` (`.docx` via `docx-extract.ts`) — providers only accept images/PDFs as file parts. Some models reject PDFs (`pdfAttachments: false`).
8. **Provider SDKs**: all models go through `@ai-sdk/gateway`; `@ai-sdk/google` is imported only for provider-option types.
9. **SVG imports**: a Turbopack SVGR rule in `next.config.ts` turns **every** `.svg` import into a React component.
10. **Static assets**: files in `public/` are served from `/`, never `/public/...`.
11. **Hidden deps**: `redis` and `@opentelemetry/api-logs` look unused but are required transitively — don't remove.
12. **Page translators**: Chrome/Yandex Translate swap React text nodes for `<font>` wrappers, and React then throws `removeChild`/`insertBefore` errors when it removes them (GIPITI-101). `components/dom-mutation-guard.tsx` (mounted in the root layout) patches `Node.prototype` to absorb these errors. Don't remove it as dead code. When UI text swaps between variants, wrap each variant in its own element instead of mixing bare text with siblings.


## Agent skills

### Issue tracker

Issues live in Linear (team key `GIPITI`, e.g. GIPITI-98), via the Linear MCP tools. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
