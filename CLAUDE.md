# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**This file is loaded into every session, so it stays small.** A fact about one area goes to that
area's nested `CLAUDE.md` (see "Area notes"), never here. A new nested file gets a row in the table.
This file is at most 20 480 bytes; `tests/architecture/claude-md.test.ts` checks both rules.

## Project Overview

GIPITI — a Next.js 16 (App Router, Turbopack) AI chat app for the Russian market. Multi-provider LLMs (OpenAI, Google, Anthropic, xAI, DeepSeek, Perplexity, ByteDance, Kling, …) all reached through the Vercel AI Gateway, plus image/video generation, document-generation tools, web search, projects, a public OpenAI-compatible API and a public SEO marketing site. Billing is **pure pay-per-use**: users hold a money balance (RUB by default) that is charged per request. Stack: TypeScript, PostgreSQL + Drizzle ORM, NextAuth v5 beta, AI SDK, CloudPayments, Resend.

## Development Commands

Standard scripts (dev, build, db:*, lint, format) are in `package.json`.

**After making changes, run `pnpm check` and fix everything it reports before calling the work done.** It runs typecheck, lint + formatting (Biome), and unit tests in parallel, then `next build` (skipped while the static checks fail). Passing steps print one line each and failing steps print their full output. It works in fresh worktrees without `.env` files: placeholder values cover the env vars the build needs, and it never touches the DB. Use `pnpm check:fast` (no build) for quick iterations, but finish with a full `pnpm check`. Formatting failures are fixed with `pnpm format`.

Non-obvious ones:

```bash
pnpm check                       # full 360° check: typecheck + lint/format + unit tests + build (~45s)
pnpm check:fast                  # same without the build (~12s)
pnpm typecheck                   # tsc --noEmit
pnpm build                       # NOTE: checks the client contract, runs DB migrations, then next build
pnpm test:unit                   # Vitest; picks up **/__tests__/**/*.test.ts and tests/characterization/
pnpm test:integration            # Vitest against a real local Postgres (TEST_POSTGRES_URL); **/__integration__/**/*.test.ts
pnpm check:characterization-diff # fails if an existing characterization test changed beyond its import paths
pnpm api:spec                    # regenerate the v1 OpenAPI snapshot and the client's contract.generated.json
pnpm vitest run lib/ai/__tests__/model-registry.test.ts   # single unit test file
pnpm test                        # Playwright E2E (starts `pnpm dev` via webServer)
pnpm test:ru-smoke               # Playwright smoke against the deployed site through a Russian mobile proxy (docs/ru-mobile-proxy-smoke.md)
pnpm exec playwright test tests/e2e/login.test.ts         # single E2E file
pnpm models:list                 # list AI Gateway models
pnpm prompts:sync                # sync prompt library from Google Sheet
npx tsx scripts/seed-subscriptions.ts   # seed Subscription catalog from lib/subscription/subscription-tiers.ts
npx tsx scripts/add-tokens.ts <userId> <amountMajor> [description]  # credit a user's top-up balance
```

CI (`.github/workflows/`) runs typecheck, lint, unit tests with coverage, the characterization diff guard, integration tests, the API breaking-change check (`api-breaking`), and Playwright.

Playwright runs in six shards (`playwright.yml`); the one check to require is `browser-tests`. A documentation-only change (`scripts/ci/detect-code-changes.sh`; `content/blog/` is not documentation) skips the shards, and on a PR also the integration tests. A shard runs only part of the suite, so a spec seeds every row it needs, or `tests/global-setup.ts` does. In a workflow call `pnpm exec playwright test`, not `pnpm test --reporter=...`: pnpm takes `--reporter` for itself.

### Test layers

- **Unit** (`**/__tests__/`): everything external mocked with `vi.mock`. Always mock by `@/` path, never by a relative one: a relative mock silently stops applying when a file moves.
- **Characterization** (`tests/characterization/`): pin the current behaviour of the money and auth entry points while code moves. They import the code under test only through `tests/characterization/targets/`. An existing test may change only in its import / `vi.mock` paths (`pnpm check:characterization-diff`, enforced in CI). A PR that changes pinned behaviour on purpose says so in its body and carries the `characterization-change` label.
- **Integration** (`**/__integration__/`, `pnpm test:integration`): real Postgres, no module-path mocks; outbound HTTP is stubbed with `vi.spyOn(globalThis, "fetch")`. Not part of `pnpm check`. `TEST_POSTGRES_URL` must be a local database whose name ends in `_test` (the tests truncate tables); it is created and migrated on the first run. Helpers live in `tests/integration/`.

## Layering and moving code

- Code under `server/modules/` may not import `next` (`next/headers`, `next/server`, …), `@orpc/*` or `server/api/` (`tests/architecture`). `next-auth` is allowed.
- `server/` may not import `app/`. `client/shared/api/contract.ts` is the only file in `client/` that may import `server/`.
- A `fetch` to another service on a user's path goes through `fetchWithDeadline` (`server/http/fetch-with-deadline.ts`): it limits headers and body, and tells a timeout from the caller's own stop.
- API contract files (`server/api/v1/**/contract.ts`) import only `zod`, `@orpc/contract` and other contract files.
- Server code is moving to `server/` in steps. A move PR is `git mv` plus a scripted rewrite, with no logic edits. Read `docs/moving-files.md` before moving files; it also lists what moved where and what stays in `lib/`.
- Legacy routes and server actions stay alive for tabs opened before a deploy and call `recordLegacyHit` (rules in `docs/moving-files.md`).

## Route groups

- `app/(chat)` — the authenticated app (chat, projects, prompt library) and its APIs under `app/(chat)/api/*`
- `app/(auth)` — login/register/reset pages and their server actions, the NextAuth route (the config itself is `server/modules/auth/next-auth.ts`), manage-subscription + payment hook
- `app/(site-v2)/site-v2` — the new versions of the public pages, seen only under the public addresses (test `site_v2`)
- `app/(app-page)` — `/app`, the page of the Android app, and its downloads; outside the A/B test
- `app/(marketing)` — public landing, `/models` catalog + per-model landings (data in `lib/marketing/`), blog (`content/blog/*.md`), the developers section (`developers/`)
- `app/subscription` — email verification only (`verify-email/`); the other addresses under it redirect to the account
- `app/account` — the account area
- `app/api` — cron, webhooks (CloudPayments, Resend), payment/top-up intents, health, log, agent-markdown, the public API (`public/`), API v1 (`v1/`)
- `proxy.ts` — Next 16's middleware: redirects for `PROTECTED_ROUTE_PATTERNS` (new authenticated pages must be added there; everything else falls through so unknown paths 404), signup gating via the `isSignupEnabled` flag, `Accept: text/markdown` rewrites, and the public site A/B test (public pages rewritten to `/site-v2/...` by the `isNewLandingEnabled` flag)

## Area notes

**Read the file of every area you are about to change, before changing it.** A nested `CLAUDE.md` is
loaded on its own only when a file of its folder is read, so open it yourself when the code you
change lives elsewhere (a screen, a route, a hook).

| Area | Read first |
| --- | --- |
| Chat turn (`POST /api/chat`), chat model lock, image fitting | `app/(chat)/api/chat/CLAUDE.md`, `server/modules/chat/CLAUDE.md` |
| Models, providers, gateway catalog, model picker | `lib/ai/CLAUDE.md`, `server/integrations/ai-gateway/CLAUDE.md` |
| Balance, charges, bonuses, subscription, turn budget | `server/modules/billing/CLAUDE.md`, `server/modules/subscription/CLAUDE.md` |
| Referral program | `server/modules/referrals/CLAUDE.md` |
| Paywall window | `server/modules/paywall/CLAUDE.md`, `components/paywall/CLAUDE.md` |
| CloudPayments webhooks | `server/webhooks/cloudpayments/CLAUDE.md` |
| Payment intents | `server/modules/payments/CLAUDE.md` |
| Sign-in, sign-up, sessions, rate limits, client IP | `server/modules/auth/CLAUDE.md` |
| Public API and API keys | `server/modules/public-api/CLAUDE.md`, `server/modules/api-keys/CLAUDE.md`, `app/api/public/CLAUDE.md` |
| API v1 (`server/api/`) | `server/api/CLAUDE.md` |
| Web API client and the screens on v1 (billing, payments, projects, uploads, voice, API keys, memory) | `client/shared/api/CLAUDE.md` |
| Any new or changed screen: style, components, texts | `DESIGN.md` |
| Message rendering, `?query=`, security headers | `components/elements/CLAUDE.md` |
| Question cards (`askUser`) | `components/questions/CLAUDE.md` |
| Client state, composer, project choice | `contexts/CLAUDE.md`, `components/composer/CLAUDE.md` |
| Account area | `app/account/CLAUDE.md` |
| Uploads, files | `server/modules/uploads/CLAUDE.md` |
| Projects | `server/modules/projects/CLAUDE.md`, `components/projects/CLAUDE.md` |
| Search across past chats | `server/modules/chat-search/CLAUDE.md` |
| Voice dictation (server) | `server/modules/voice/CLAUDE.md` |
| Memory | `server/modules/memory/CLAUDE.md`, `components/memory/CLAUDE.md` |
| Integrations (all services) | `server/modules/integrations/CLAUDE.md` |
| Public site A/B test (proxy, flag, preview, exposure, the new pages) | `lib/experiments/CLAUDE.md`, `docs/experiments/landing-v2.md` |
| Analytics | `core/analytics/CLAUDE.md`, `client/shared/analytics/CLAUDE.md`, `components/analytics/CLAUDE.md` |
| Developers section (marketing) | `app/(marketing)/developers/CLAUDE.md` |
| Android app: release, `/app`, downloads | `lib/app-release/CLAUDE.md` |
| Blog, article renderer | `components/blog/CLAUDE.md` |
| Agent discovery, markdown views | `lib/agent-discovery/CLAUDE.md` |
| Cron jobs | `app/api/cron/CLAUDE.md` |
| Alerts to the owner (money and cron failures) | `server/modules/alerts/CLAUDE.md`, `docs/ops/alerts.md` |
| Letters | `server/modules/email/CLAUDE.md` |
| Moving files, what moved, legacy routes | `docs/moving-files.md` |

Recipes for adding a model, a tool, or changing the DB schema: `repo-recipes` skill (`.claude/skills/repo-recipes/SKILL.md`).

### Errors

`ChatSDKError` (`lib/errors.ts`) with codes `"{type}:{surface}"` (e.g. `quota_exceeded:chat`, `unauthorized:api`, `conflict:chat` for a request that names a model of another mode than the chat's, 409); `.toResponse()` maps to HTTP status. Database errors are logged, not exposed.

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

### Pull requests and merging (the owner's standing rule, 2026-12-29)
- When a task the owner asked for is finished and checked, open the PR, wait until every CI check is green, merge it, wait for the production deploy, check the change on production, then report. Do not ask at each step.
- Ask the owner before merging when the PR touches money (billing, payments, subscription, prices, bonuses, referrals), sign-in or sessions, a DB migration, a legal text, or security and access rules.
- Turning a flag on for everyone always needs the owner's yes, even when the code is already merged.
- "Do not merge" in the task wins over this rule. A question or an investigation is not a task to ship.
- Merge only a PR made for that task. Never bypass a failing check; a new push means waiting for the checks again.
- After the merge remove the worktree of that PR if it is clean and no session uses it, and bring the main checkout up to date with `git pull --ff-only`. If local files block the pull, say so and leave them.

### i18n
- No next-intl — a small in-house shim in `lib/i18n/translate.ts` exposes `useTranslations(ns)` / `await getTranslations(ns)` with the same shape.
- Russian only: strings in `messages/ru.json`; the `errors` namespace lives in `messages/ru.errors.json` (loaded separately by root error boundaries).
- The browser gets those two files only. The legal documents and the API docs texts are in `messages/ru.server.json`, read by server components through `lib/i18n/server-translate.ts`; `lib/i18n/__tests__/shipped-messages.test.ts` fails when such a text is asked for through `translate.ts` or reaches a client component's imports.
- Never hardcode UI strings.

## Environment Variables

See `.env.example` (`AUTH_SECRET`, `AI_GATEWAY_API_KEY`, `AI_GATEWAY_STT_API_KEY` (a Gateway API key for voice dictation, required in production where chat uses OIDC), `BLOB_READ_WRITE_TOKEN`, `BLOB_UPLOAD_FRONT_URL` (optional, the upload front on our proxy, `https://gipiti.ru/_blob-upload` in production), `POSTGRES_URL`, `REDIS_URL`, Resend vars, `NEXT_PUBLIC_APP_URL`, `FLAGS`/`FLAGS_SECRET`, `PROMPTS_SHEET_*`, `BLOG_PREVIEW_KEY`). `API_TOKEN_SECRET` (at least 32 characters; optional `API_TOKEN_SECRET_PREVIOUS` while rotating) signs API access tokens: outside production a built-in development value is used when it is unset, in production the token endpoints and bearer requests answer 500 without it while the website keeps working. `TRUSTED_PROXY_SECRET` (at least 32 characters; the same value is in the nginx proxy's config) lets the app read the visitor's address that the proxy passes on; unset, visitors from Russia share the proxy's address as their rate-limit key. `AI_GATEWAY_PUBLIC_API_KEY` (optional) is a Gateway key reserved for the public API, so its spend shows apart in the gateway's dashboard; the public API tries it before `AI_GATEWAY_API_KEY` and then the Vercel OIDC token, and answers 503 `service_unavailable` when none of the three exists. `PUBLIC_API_BASE_URL` (optional) is the base URL shown on the keys page and the docs (`https://api.gipiti.ru/v1`); unset, it is `NEXT_PUBLIC_APP_URL` plus `/api/public/v1`. Also needed but missing from the example: `CLOUDPAYMENTS_PUBLIC_ID`, `CLOUDPAYMENTS_API_SECRET`, `CRON_SECRET`. Redis (`server/integrations/redis/client.ts`) accepts either `REDIS_URL` (+`REDIS_TOKEN`) or Upstash `KV_REST_API_URL` + `KV_REST_API_TOKEN`; without it resumable streams are disabled.

Optional fronts on our proxy for visitors in Russia: `BLOB_UPLOAD_FRONT_URL`, `BLOB_READ_FRONT_URL`, `VOICE_GATEWAY_FRONT_URL`.

`APP_ERRORS_SENTRY_DSN` (optional) is where `/api/v1/app-errors` sends the app's error reports; unset, 404.

`OPS_ALERT_TELEGRAM_BOT_TOKEN` and `OPS_ALERT_TELEGRAM_CHAT_ID` (both optional, production only) send the owner's alerts to Telegram; without them they go by e-mail.

## Common Gotchas

Gotchas about one area are in that area's file under the same numbers (4, 13 to 23).

1. **Message schema**: use `Message_v2` / `Vote_v2`, not the deprecated tables. `Vote_v2` PK is (chatId, messageId); `Document` PK is (id, createdAt).
2. **Document table** only stores generated tool output (`kind` = image | video | pdf | docx | markdown | txt | csv | pptx). `kind` is a TS-only varchar enum — adding a kind needs no migration.
3. **Migrations**: SQL files in `server/db/migrations/`, applied by `pnpm db:migrate`. `pnpm db:generate` is currently broken (drizzle-kit 0.25 vs drizzle-orm 0.45) — hand-write migrations + journal entries. Drizzle puts Postgres SQLSTATE on `error.cause` (see `server/db/unique-violation.ts`).
5. **Gateway provider metadata**: Google models report under `providerMetadata.vertex`, not `google`. The gateway silently drops unknown image/video params — verify a new param actually changes output.
6. **Reasoning**: every model sends its reasoning natively, and OpenAI does so as summaries, which `getProviderOptions` asks for with `reasoningSummary`. Never ask a model in a prompt to write its reasoning in tags, because OpenAI cuts such answers off as a policy violation. The only `extractReasoningMiddleware` wrapper left is a guard on `minimax-m3.1-flash`, and native-reasoning models should not be wrapped.
7. **Text attachments**: `.md`/`.txt`/`.csv`/`.tsv`/code uploads are validated by extension (browser MIME is unreliable), normalised to UTF-8 on upload (BOM stripped, Windows-1251 re-encoded), and inlined as text for the model by `lib/ai/text-attachments.ts` (`.docx` via `docx-extract.ts`, `.pptx`/`.potx` via `pptx-extract.ts`: slide texts, tables and notes; `office-extract.ts` reads both under one 30 s deadline through `document-attachments.ts`) — providers only accept images/PDFs as file parts. `.ppt` and `.pptm` are refused. Some models reject PDFs (`pdfAttachments: false`).
8. **Provider SDKs**: all models go through `@ai-sdk/gateway`; `@ai-sdk/google` is imported only for provider-option types. The repo has one copy of the AI SDK (`ai` 7); streaming transcription (`streamTranscription`) comes from `ai` itself. The two places that use it (`server/integrations/gateway-stt/` and `components/composer/voice/`) still load it with a dynamic `import("ai")`, so the transcription code stays out of the chat bundle and the other v1 routes.
9. **SVG imports**: a Turbopack SVGR rule in `next.config.ts` turns **every** `.svg` import into a React component.
10. **Static assets**: files in `public/` are served from `/`, never `/public/...`.
11. **Hidden deps**: `redis` and `@opentelemetry/api-logs` look unused but are required transitively — don't remove.
12. **Page translators**: Chrome/Yandex Translate swap React text nodes for `<font>` wrappers, and React then throws `removeChild`/`insertBefore` errors when it removes them (GIPITI-101). `components/dom-mutation-guard.tsx` (mounted in the root layout) patches `Node.prototype` to absorb these errors. Don't remove it as dead code. When UI text swaps between variants, wrap each variant in its own element instead of mixing bare text with siblings.

## Agent skills

### Subagents

A feature goes from "I want X" to production along `docs/agents/workflow.md`, started by `/feature`: read it before planning or running one. Roles, each on the model in `.claude/agents/`:

- `scout` (Haiku) searches the code. Use it when an answer needs more than about five files.
- `analyst` (Sonnet) answers questions from production data and logs, read-only.
- `designer` (Opus) draws screens before the plan; `coder` (Sonnet) writes code from a self-contained brief.
- `review` (Opus) is the critic; `tester` (Sonnet) checks the running app, one at a time.
- `manager` (Opus) runs an approved plan in the background, up to the merge.

Never pass `model`: to change a role's model, edit its file. The hook `scripts/hooks/guard-agent-model.mjs` refuses another model, `general-purpose` agents and forks. Other built-in agents run on Sonnet (`CLAUDE_CODE_SUBAGENT_MODEL`). Workflow scripts are not covered by the hook.

### Issue tracker

Issues live in Linear (team key `GIPITI`, e.g. GIPITI-98), via the Linear MCP tools. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
