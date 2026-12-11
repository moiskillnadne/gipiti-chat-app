---
date: 2026-12-11
status: accepted
branch: feat/developers-section
session: f85cb7e5-b091-4292-9069-e88c09f09adb
---

# Public developers section and API guides for search (phase 1)

## Context

The public OpenAI-compatible API (`https://api.gipiti.ru/v1`, already answering) has no public,
indexable page: the docs live behind login at `/api-keys/docs` and the site has no API content.
The research in `reports/SEO страницы для API GIPITI.md` (Wordstat 06.11-05.12.2026, Yandex
Webmaster, GSC, competitor teardown, live Yandex results of 11.12.2026) showed:

- Demand sits in "how to pay / get a key / connect a client" queries, not in "what is an API".
- In Yandex, vendors' own guide pages rank for these queries, even on small domains. How-to
  queries carry no ads above the results; commercial heads carry 5-7 ad blocks.
- On gipiti.ru blog posts get into Yandex search and the ~60 templated model landings do not,
  so no per-model API pages.
- Dictator has a "Custom (OpenAI-compatible)" form that needs `/models`, `chat/completions` and
  Responses for GPT models, all of which the API has. Few vendor guides exist yet.

Outcome: a public hub `/developers`, public docs `/developers/docs` with a live price table in
rubles, and guides in the blog, all released together when the owner opens the API to everyone.

Owner decisions (11.12.2026): publish together with opening `isApiKeysEnabled` to all; section
prefix `/developers`; no Claude Code guide and no `/v1/messages` in this phase; no block for
legal entities yet (planned later).

## What gets built

### 1. Launch switch

`lib/marketing/developers-config.ts`: `IS_DEVELOPERS_SECTION_ENABLED = false`, same idea as
`IS_BLOG_INDEX_ENABLED` (`lib/blog/config.ts`). While false: both pages `notFound()`, no sitemap
entries, no nav or footer link, no markdown view. Guides stay `published: false`. Launch is one
small PR that flips the constant and publishes the posts.

### 2. Share the pure docs helpers (pure move, own commit; done in a smaller form)

The docs cards are NOT moved to `components/api-docs/`: they depend on
`app/api-keys/_components/api-keys.module.css`, `key-icons`, `copy-button`,
`use-copy-to-clipboard` and `app/subscription/_components/dashboard.module.css`, so a move would
make `components/` import `app/`. The public page imports them where they are
(`@/app/api-keys/docs/_components/*`; `app/api-keys` already imports a stylesheet from
`app/subscription`). Only the three pure modules moved, with `git mv` and the codemod:
`lib/api-docs/{code-snippets,cursor-base-url,error-rows}.ts`. `group-models-by-provider.ts` and
`provider-order.ts` stay in `app/api-keys/docs/_lib/`. The cards render in a dark token scope
(`app/(marketing)/developers/developers.module.css`) that redefines the light tokens of
`globals.css`, so neither the cards nor their stylesheets change.

### 3. Public price list

- `server/modules/public-api/list-public-model-prices.ts`: reads `getGatewayCatalog()`
  (`server/integrations/ai-gateway/catalog.ts`) and `getLatestFxRate("RUB")`
  (`server/modules/billing/fx.ts`), returns `listModelPrices({ catalog, currencyCode: "RUB",
  pricing: { minorUnits: RUB_MINOR_UNITS, fxRate } })`. No session, no flag, no `next` import.
- `app/(marketing)/developers/_lib/load-public-prices.ts`: maps to `ApiModelDto[]` with
  `toApiModelListDto` (`server/api/v1/_mappers/api-model.ts`), returns `null` on any failure
  (the `loadModels` pattern of `load-docs-page-data.ts`) and returns `null` without a query when
  `POSTGRES_URL` is unset, so `pnpm check` in a fresh worktree still never touches the DB.
  `ModelsCard` already renders the `null` state.

### 4. Pages (`app/(marketing)/developers/`)

Skeleton copied from `app/(marketing)/models/page.tsx`: `LandingNav` + `LandingFooter`,
`metadata` with absolute title, canonical, `DEFAULT_OG_IMAGE`, JSON-LD through `toJsonLdString`,
`revalidate = 3600`.

- `/developers` (hub). Copy as typed data in `lib/marketing/developers-content.ts` (the marketing
  convention, also feeds the markdown view). Sections in `components/developers/`, each under 200
  lines: hero (H1 "API нейросетей в России: один ключ для GPT, Claude, Gemini и DeepSeek"), three
  steps to a key (register, verify email, 500 RUB paid in total, create a key), code sample from
  `buildCurlSnippet` / `buildSdkSnippet`, price rule and a few example prices from the price
  list, what is different (one balance with the chat, monthly limit per key, "errors as answer",
  published error table), honest limits (text models only, no files, no embeddings, no Anthropic
  Messages so no Claude Code), list of guides (blog posts of the new category, so a new guide
  appears by itself), FAQ, CTA to `/register` and `/api-keys`. JSON-LD: BreadcrumbList + FAQPage.
- `/developers/docs`. The moved cards with public props: `getPublicApiBaseUrl()`,
  `deriveCursorBaseUrl`, `MAX_ACTIVE_API_KEYS`, prices from the loader. Plus a short public
  header and "what is not supported". New strings for it go to `messages/ru.json`
  (`developers.docs.*`), as the cards already use that file. JSON-LD: BreadcrumbList.

### 5. Blog: developer category

- `lib/blog/schema.ts`: add `"Разработчикам"` to `BLOG_CATEGORIES` (the index chips and the
  preview form read the list).
- `components/blog/blog-cta.tsx`: optional `variant` (`"chat"` default, `"developers"`); the
  article page passes it by category. The developers variant links to `/developers`; strings in
  `messages/ru.json` under `blog.cta.developers.*`.
- `lib/blog/__tests__/content.test.ts`: links to `/developers...` must be known paths; a post of
  the new category must link to `/developers`.

### 6. Wiring and docs

- `app/sitemap.ts`: `/developers` (0.9) and `/developers/docs` (0.8), only when the switch is on.
- `lib/marketing/landing-nav-links.ts` and `components/landing/landing-footer.tsx`: link "API"
  to `/developers`, only when the switch is on.
- `lib/agent-discovery/markdown/`: `paths.ts`, `index.ts`, new `developers.ts` builder for both
  paths; extend the list in `lib/agent-discovery/__tests__/agent-discovery.test.ts`.
- `docs/agent-discovery.md`: fix the stale lines 85-87 (API keys and bearer tokens exist) and
  list the new pages. `CLAUDE.md`: the section, the switch, the blog category, the moved files.

### 7. Guides (`content/blog/*.md`, all `published: false` until launch)

Titles use the measured phrasing ("в России", "оплата в рублях", "ключ"); "без VPN" stays out of
titles. Every guide follows one skeleton: prerequisites, exact field names, a `curl` check,
which model to pick with its price per 1M tokens on a stated date and a link to the live table,
error table, "what will not work", "Проверено: дата, версия".

| Slug | Target queries (monthly, Wordstat) | Must be verified before writing |
|---|---|---|
| `telegram-dictator-svoi-api-klyuch` | "telegram dictator", "dictator api ключ" (not measured, fresh topic) | The `TelegramMessenger/Dictator` source: custom-provider form, `/models` check, Responses for GPT, memory without `/embeddings`. Owner's live test |
| `claude-api-v-rossii` | "claude api" 19.4k, "api ключ claude" 2.1k, buy / in Russia ~2k | Claude models served and their prices; states plainly that the format is OpenAI-compatible, not Anthropic Messages |
| `analog-openrouter-v-rossii` | "openrouter аналоги" 568, "openrouter в россии" 845, "openrouter пополнить" 1,015 | No dates of OpenRouter's block without an official source; honest "what OpenRouter has and we do not" |
| `opencode-api-klyuch` | "opencode api" 3.5k, "opencode ключ" 1.5k, "подключить opencode" 2.8k | `opencode.ai/docs/providers` custom provider config; a live run against a real key |
| `deepseek-api-v-rossii`, `gemini-api-v-rossii`, `openai-api-v-rossii` | payment tails 6.4k / 1.35k / 0.5k, "api ключ gemini" 2.9k, "api ключ openai" 2.1k | Same as Claude; written after the first four |

The research report is committed with the guides as
`docs/research/2026-12-11-seo-pages-for-the-api.md`, because the briefs cite its numbers.
`research_notes/` stays untracked.

## Order of work

Branch from `main` (not from `fix/api-card-mobile`), three PRs against `main`:

1. **Code.** Steps 1-6: the helper move commit first, then the switch, price list, pages, blog category,
   wiring, tests, docs. Ships dark (switch off).
2. **Content.** The first four guides as drafts, then the three provider guides, plus the report.
3. **Launch.** Flip the switch, set `published: true`. Merged only after the owner's checklist.

Roles: `coder` writes the code from briefs, the guide texts are written in the main session from
primary sources, `review` reads each PR before it is opened.

Owner's checklist before PR 3:

- Open `isApiKeysEnabled` to everyone.
- Run Dictator and OpenCode (and Cursor, if time allows) against a real key and report what
  differs from the drafts.
- Legal read of the wording about access from Russia.
- Read the hub copy, including the stated price rule (provider price x 1.5).
- Check that `api.gipiti.ru` opens from Russian mobile networks (MTS, MegaFon) without a VPN: it
  resolves straight to Vercel, and those networks cut some Vercel hosts. The hub's VPN answer
  only claims that provider geo-blocks do not apply; a stronger "works without a VPN" claim
  waits for this check.
- Confirm the FAQ answers about request logging (names Vercel AI Gateway) and about API debt
  for subscribers (the review of PR 1 added both).

After launch: submit the new URLs for recrawl in Yandex Webmaster (150 a day are free), then
look at pages in search, queries by URL and "Видимость в Алисе AI" after 2 and 6 weeks.

## Risks

- **Static render with live data.** `getGatewayCatalog` fetches with `cache: "no-store"`; how
  that combines with `revalidate` on the installed Next version is unverified. Read the Next docs
  for route caching first; the build output must show both pages as static with a 1 h
  revalidate. Fallback: wrap the loader in a cached function with a 1 h lifetime.
- **Prices at build time.** A production build reads the FX table once; an empty table or a
  catalog outage gives the "prices unavailable" state until the next revalidation, not an error.
- **Look of the docs cards on the dark marketing layout.** They were styled for the app shell;
  check both pages in the browser at desktop and mobile widths before opening PR 1.
- **Promises ahead of the product.** Every claim on the pages comes from code constants
  (`API_USAGE_MARKUP`, `API_KEYS_MIN_PAID_MAJOR_UNITS`, `MAX_ACTIVE_API_KEYS`, the rate limits),
  not from typed-in numbers, so a change in the code changes the page.
- **Overlap with existing posts.** `claude-v-rossii-bez-vpn` targets the chat; the new Claude
  guide targets the API and the two link to each other, so they do not compete for one query.
- **Ranking is not guaranteed.** The site has SQI 10 and only brand traffic in Yandex; first
  results are expected on long tails, and the numbers above are broad-match upper bounds.

## Out of scope

Cursor, Codex CLI and "any OpenAI-compatible client" guides (phase 2); Claude Code and
`/v1/messages`; a block for legal entities; per-model API pages; replacing `/api-keys/docs` with
a redirect to the public docs (natural follow-up after launch); placements on vc.ru or Habr.

## Verification

- `pnpm check` (typecheck, Biome, unit tests, build), plus the existing
  `pnpm exec playwright test tests/e2e/api-keys.test.ts` after the move.
- New unit tests (mocks by `@/` path): the price list (catalog + FX mocked; `null` on a throw and
  without `POSTGRES_URL`), `developers-content` (FAQ present, every internal link resolves), the
  switch (sitemap and nav with it on and off), markdown paths, the blog category and CTA variant.
- In the browser pane on the dev server, with the switch on locally: `/developers` and
  `/developers/docs` render, JSON-LD and canonical are in the HTML, the price table shows rubles
  with the local FX row and the fallback text without it, mobile width holds; a draft guide
  renders code blocks, tables and the developers CTA.
- `curl -H "Accept: text/markdown" localhost:3000/developers` returns markdown;
  `/sitemap.xml` lists both pages; `/robots.txt` is unchanged.
- With the switch off: both paths answer 404 and are absent from the sitemap and the nav.
