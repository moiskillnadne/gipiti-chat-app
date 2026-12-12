---
date: 2026-12-12
status: accepted
branch: feat/analytics-core
session: 0a0bf7ff-23a3-41ff-8600-79918b34f337
---

# Product analytics layer with swappable sinks and the visit → payment funnel

## Context

The owner wants to see how each new feature changes the funnel. Today the site
has Yandex Metrika (`components/yandex-metrika.tsx`, Webvisor on) and Vercel
Analytics page views, but **no product event is sent anywhere**: no `reachGoal`,
no `track()`. Metrika also gets only the first page load, because SPA
navigations are never reported, and it is mounted in every environment, so local
runs and CI would pollute any goal we add.

Decisions already made with the owner:

- One typed `track()` in the app; destinations ("sinks") are pluggable, so a
  tool can be replaced or added without touching call sites.
- First sinks: **Yandex Metrika** (ready-made funnel report, Webvisor) and **our
  own table in Postgres** (not cut by ad blockers or RU networks, joins exactly
  with users and money, read by `../admin-dashboard`).
- First funnel to cover: visit → sign-up → first message → paywall → payment.

Outcome: every funnel step is an event defined in one catalogue, visible in
Metrika and in our database, with the feature flags of the visitor attached, so
a funnel can be compared "flag on vs off" and "before vs after a release".

## Design

### Pieces

| Piece | Path | Role |
|---|---|---|
| Event catalogue | `core/analytics/events.ts` (first `core/` module: zod only) | One zod schema per event; `AnalyticsEventName` and props types are inferred from it. The only place an event is defined. |
| Tracker | `client/shared/analytics/` | `createAnalytics(deps)` (pure) and the singleton's `track(name, props)`, `trackPageView(path)`, `identify({ userId, flags? })` (absent flags keep the current ones for the same user, another user resets them). There is no `setAnalyticsContext`: flags reach the context through `identify`. |
| Sink list | `client/shared/analytics/sinks.ts` | The array of active sinks. **Swapping a tool = editing this file.** |
| Sinks | `client/shared/analytics/sinks/` | `yandex-metrika-sink.ts`, `first-party-sink.ts`, `debug-sink.ts`. |
| React glue | `components/analytics/` | `analytics-page-views.tsx`, `analytics-identity.tsx`, `tracked-link.tsx`; the async server loader that feeds the identity component is `app/_components/analytics-identity-loader.tsx` (`components/` may not value-import `server/`). |
| Ingest | `server/api/v1/journal/`, `server/modules/analytics/` | `POST /api/v1/journal` writes rows to `AnalyticsEvent`. |

```ts
type AnalyticsSink = {
  readonly name: string;
  readonly track: (event: TrackedEvent) => void;       // { id, name, props, context, occurredAt }
  readonly page?: (view: PageView) => void;             // { path, referrerPath }
  readonly identify?: (identity: AnalyticsIdentity) => void; // { userId, flags }
};
```

Rules of the layer:

- `track()` never throws and never awaits. Each sink call is wrapped; a failing
  sink is reported once through `clientLog.error` and the other sinks still run.
- Props are flat (`string | number | boolean`), with no personal data: no email,
  no message text, no file name. The same shape fits Metrika goal params, jsonb
  and any later tool.
- Event names are `object_action` in snake_case, past tense
  (`signup_completed`). The Metrika goal identifier is the event name.
- Every event carries a shared `context`: `flags` (the visitor's feature flags),
  `buildId` (`NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`), `viewport` (`mobile` /
  `desktop`), first-touch `utm` (from the existing `utm_params` cookie).
- The client imports the catalogue with `import type` only, so zod does not
  enter the bundle through it.
- One source per event. Events are fired on the client. Facts the database
  already holds exactly (account created, message stored, card charged, renewal,
  refund) are **not** duplicated as server events: the funnel in the admin
  dashboard reads them from `User`, `Message_v2` and `Transaction`. The
  CloudPayments webhooks are not touched.

### Yandex Metrika sink

- `track` → `ym(id, "reachGoal", name, { ...props, ...flags })`;
  `page` → `ym(id, "hit", url, { referer })` on every navigation after the first (origin + pathname, no query; `/chat` → `/chat/<id>` is not a navigation);
  `identify` → `ym(id, "setUserID", userId)` and `ym(id, "userParams", { UserID, ...flags })`
  (flags as user params make "flag on / off" a Metrika segment).
- `components/yandex-metrika.tsx` is split: a tiny inline script defines the
  `ym` queue stub and queues `init` before hydration (`beforeInteractive`, so the first effects' calls are queued), the 250 KB
  `tag.js` still loads with `lazyOnload`. Calls made before the tag loads wait
  in Metrika's own queue. The counter id moves to
  `client/shared/analytics/yandex-metrika-config.ts`.
- The counter is rendered only when `VERCEL_ENV === "production"`
  (`app/layout.tsx`, a server component). The sink is a no-op when `window.ym`
  is absent. **Behaviour change:** previews, local runs and CI stop sending data
  to the production counter.

### First-party sink and ingest

- Sink: buffers events and sends them with `navigator.sendBeacon`
  (JSON `Blob`) after 1 s, at 10 events, and on `pagehide` /
  `visibilitychange: hidden`. Body: `{ anonymousId, sentAt, events[] }`.
- `anonymousId`: cookie `gipiti_aid` (uuid, 400 days, `samesite=lax`), written
  on the client like `components/utm-capture.tsx` does
  (`client/shared/analytics/anonymous-id.ts`).
- Endpoint `POST /api/v1/journal`, `callerAccess("optional")`: the user id comes
  from the session, never from the body. The path avoids `events`, `analytics`,
  `track`, `collect`, which ad-block lists match. It answers 204 always; an
  event with an unknown name or props that fail its schema is dropped and
  counted in one warning line (old tabs must not break). Limits: 20 events and
  16 KB per request, a new fail-open limiter by client address
  (`checkJournalRateLimit` in `server/http/rate-limit.ts`, address from
  `getClientIp`). The insert runs in `after()` from the router.
- Table `AnalyticsEvent` (migration `0062_analytics_event.sql`, hand-written,
  `lock_timeout = '5s'`): `id uuid PK` (made by the client, `ON CONFLICT DO
  NOTHING` makes a resent beacon harmless), `name varchar(64)`,
  `source varchar(8)`, `user_id uuid NULL → User ON DELETE CASCADE`,
  `anonymous_id uuid NULL`, `path varchar(512)`, `props jsonb`, `context jsonb`,
  `created_at timestamp`. `created_at` is the server's receive time minus
  `sentAt - occurredAt` (clamped to 0..60 s), so order survives a wrong client
  clock. Indexes: `(name, created_at)`, `(anonymous_id, created_at)`,
  `(user_id, created_at) WHERE user_id IS NOT NULL`.
- An anonymous visitor is tied to an account by any row that has both ids (the
  first event after sign-up or login in that browser).

### Debug sink

Pushes events into `window.__gipitiAnalytics` when that array exists. Playwright
creates it with `addInitScript`, which is how e2e asserts the funnel.

## Events of the first funnel

| Event | Props | Where it fires (client) |
|---|---|---|
| page view | `path` | `AnalyticsPageViews` (`usePathname`) in `app/layout.tsx` |
| `signup_cta_clicked` | `placement` | `TrackedLink` replaces the 13 `/register` links in `components/landing/*`, `components/models/*` |
| `signup_completed` | none | `app/(auth)/register/register-page-client.tsx` success effect (`:53-66`) |
| `signup_failed` | `reason` | same file, the non-success statuses of `RegisterActionState` |
| `login_completed` | none | `app/(auth)/login/login-page-client.tsx:67-82` |
| `email_verified` | none | `app/subscription/verify-email/_components/verify-email-client.tsx:100-115` (a side branch: sign-up goes straight to `/chat`) |
| `message_sent` | `modelId`, `mode`, `isFirstInChat`, `hasAttachments` | `useSettledSend` in `components/use-settled-actions.ts:85-92` |
| `paywall_shown` | `surface` (`quota_dialog` / `spend_banner`), `threshold` | `onQuotaExceeded` in `components/chat.tsx:129-137`; `hooks/use-spend-banner.ts` when the banner becomes visible |
| `paywall_cta_clicked` | `surface` | quota dialog action (`chat.tsx:~377`), `components/composer/balance-spend-banner.tsx:53-58` |
| `checkout_started` | `kind`, `planCode`, `amountMinor` | `subscribe` in `app/(auth)/manage-subscription/hooks/use-payment.ts:266`; `handleSubmit` in `app/subscription/_components/top-up-dialog.tsx:213` |
| `checkout_widget_opened` | `kind` | after `openPaymentWidget` in both |
| `checkout_abandoned` | `kind` | `onComplete` without success (`use-payment.ts:297-303`, `top-up-dialog.tsx:286`) |
| `payment_failed` | `kind`, `stage`, `failureCode` | `onFail` and the `failed` / `expired` / `timed_out` poll outcomes |
| `payment_succeeded` | `kind`, `amountMinor`, `currencyCode` | poll `succeeded` (`use-payment.ts:136`, `top-up-dialog.tsx:143`, and the dropped-flow branch `:255`); once per intent id (a `sessionStorage` marker), because recovery can run twice |

`identify` is called by `AnalyticsIdentity` (uses `useSession`, takes `flags`
as a prop) mounted inside the `SessionProvider` of `app/(chat)/layout.tsx`,
`app/subscription/layout.tsx` and `app/(auth)/layout.tsx`. The two authenticated
layouts read the user-targeted flags on the server with a new
`readAnalyticsFlags()` (`server/analytics-flags.ts`, each flag in its own
try/catch, like `checkApiKeysFlag`) in an async server loader inside
`<Suspense>`, so a failing flag never delays or breaks the layout. The
`(auth)` layout mounts `AnalyticsIdentity` without flags. Nothing server-side is added to the root
layout, so marketing pages stay static.

There is no "first message ever" signal on the client and none is added: the
funnel step is "sent at least one message", and the dashboard takes the first
`Message_v2` row.

## Order of work (one PR per stage, each against `main`)

1. **Core and Metrika.** Catalogue (already holds the schemas of the funnel events; their call sites come in stage 2), tracker, sink
   list, Metrika and debug sinks, `AnalyticsPageViews`, `AnalyticsIdentity`,
   `readAnalyticsFlags`, the Metrika component split and production gate, unit
   tests, `docs/analytics.md`, a short "Analytics" section in `CLAUDE.md`.
2. **Funnel events.** The table above, `TrackedLink`, e2e test
   `tests/e2e/analytics.test.ts` (register → send a message, assert the events
   and their order through the debug sink). Before merge the owner creates the
   JavaScript-event goals in Metrika (identifiers listed in
   `docs/analytics.md`): Metrika counts a goal only from its creation.
3. **Own table.** Migration and schema, `server/modules/analytics/`
   (`record-analytics-events.ts`, `queries/insert-analytics-events.ts`), the v1
   contract and router, limiter, first-party sink, anonymous id, `pnpm api:spec`,
   unit + HTTP + integration tests, a row in `caller-access-http.test.ts`.
4. **Funnel page in `../admin-dashboard`** (its own task spec through that
   repo's analyst → architect → tech-lead → developer → reviewer flow):
   `pnpm prisma:pull`, a funnel repository and service, page `/funnel` with the
   period picker and tester toggle, breakdown by flag and by `utm_source`.
   Steps: visitors (first page view per `anonymous_id` in the period) → clicked
   a sign-up CTA → account created (`User`) → first message (`Message_v2`) →
   paywall shown → checkout started → first real card charge (`Transaction`,
   the `isRealCardCharge` rule).
5. **Other flows**, one event at each existing single code point:
   `model_switched` (`components/use-model-switch.ts:56`),
   `voice_dictation_finished` (`voice-run-telemetry.ts:149`), `file_uploaded`
   (`client/shared/api/upload-file.ts`), `project_created`
   (`components/entity-gallery.tsx:187`), `api_key_created`
   (`use-create-api-key.ts:36`), `prompt_used` (`prompt-library.tsx:53`),
   `quiz_completed` (`quiz-reward-banner.tsx:31`), `subscription_cancelled`
   (`cancel-flow-dialog.tsx:66`), `subscription_resumed`
   (`resume-dialog.tsx:72`).

Code is written by the `coder` agent from a brief per stage and reviewed by
`review`; the main session checks last. `docs/analytics.md` holds the catalogue,
"how to add an event", "how to add a sink", the Metrika goal list and funnel
setup, and a checklist for a new feature: add its events, name its flag in
`readAnalyticsFlags`, note the release date.

## Progress

- Stage 1 (core and Metrika): PR #409.
- Stage 2 (funnel events): branch `feat/analytics-funnel-events`. Departures
  from the event table:
  - `signup_cta_clicked` in `components/blog/blog-cta.tsx` is an `onClick` on the
    existing `<a>` (no `TrackedLink`), so the blog link keeps its full page load.
  - `message_sent` is reported through an optional `onMessageSend` callback of
    `useSettledSend` (also covers the `?query=` auto-send); `modelId` is the
    model context's current model.
  - `payment_succeeded` takes amount and currency from the status DTO's
    `amount` (Money), so no RUB constant is needed; the top-up path reports from
    the dialog's poll and from `checkStatusOnce` (recheck and the dropped-flow
    recovery).
  - Top-up has no poll `payment_failed`: `top-up-poll-outcome.ts` treats
    `failed` and `expired` as not final, so only the widget's `onFail` reports.
  - `checkout_abandoned` also fires when a redirect-based method (T-Pay,
    SberPay) closes the widget before the payment completes; that payment is
    still followed and reports `payment_succeeded` later.
  - New event `payment_unconfirmed` (`{ kind }`): the subscription poll's
    `timed_out` is not a failure (a late webhook can still succeed), so
    `payment_failed` from the poll is only `failed` and `expired`.
  - The widget's `onFail("User has cancelled")` (the user closed the widget) is
    reported as `checkout_abandoned`, any other reason as `payment_failed`
    (`stage: "widget"`); `payment_succeeded` and `payment_unconfirmed` are once
    per browser, not per tab. The developers hero and CTA links are tracked
    (`developers_hero`, `developers_cta`).

## Risks

- **Metrika queue.** Goals sent before `tag.js` loads rely on Metrika's
  documented queue stub; checked in the browser before stage 1 merges (below).
- **Double `payment_succeeded`.** Recovery and `visibilitychange` re-run the
  poll; the per-intent marker and a unit test cover it.
- **Beacon and the v1 same-origin check.** A cookie POST must carry
  `Sec-Fetch-Site: same-origin` or a same-host `Origin`; `sendBeacon` sends
  them, verified by the HTTP test and in Safari by hand.
- **Table growth and bots.** Only browsers that run JS send events; limiter and
  size caps bound abuse. No retention job in this plan; row counts are checked a
  month after stage 3 and a cleanup is added to the hourly cron if needed.
- **Privacy text.** The privacy policy (`messages/ru.json`, section 9) says
  cookies serve authentication and preferences. `gipiti_aid` is an analytics
  cookie, so the owner decides whether the text changes (not legal advice).
- **`api-breaking`.** `POST /journal` is additive; after the web calls it, it
  may only grow.
- **First `core/` module.** `tests/architecture` already has the rule
  (`core/` imports only `core/` and zod); the stage 1 brief confirms the alias
  and Vitest include pick the folder up.

## Verification

- `pnpm check` after every stage; `pnpm test:integration` after stage 3
  (`server/modules/analytics/__integration__/`: insert, idempotent resend,
  anonymous → user rows).
- Unit tests (`client/shared/analytics/__tests__/`): fan-out and isolation of a
  throwing sink, context on every event, Metrika sink arguments and no-op
  without `ym`, hit skipped for the first page, batching and flush of the
  first-party sink, the anonymous id cookie, catalogue rules (snake_case names
  up to 64 characters, flat props).
- Browser pane on the local dev server: walk register → message → top-up dialog
  and read `window.__gipitiAnalytics`; after stage 3 see `POST /api/v1/journal`
  → 204 in the network list and the rows in the local Postgres.
- Metrika, once, on a local build with the production gate forced on: requests
  to `mc.yandex.ru/watch` with `page-url=goal://…` for a goal fired before the
  tag loaded, and a `hit` per navigation. After the production deploy: goal
  counts and the "Параметры событий" report the next day, then the funnel
  report built from the goals.
- Marketing pages are still static after stage 1 (`next build` route table).
