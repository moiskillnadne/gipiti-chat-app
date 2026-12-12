# Product analytics

One typed `track()` in the browser; where an event goes is decided by a list of
sinks. Call sites never name a tool.

## Pieces

| Piece | Path |
|---|---|
| Event catalogue (zod, the only place an event is defined) | `core/analytics/events.ts` |
| Flags type | `core/analytics/flags.ts` |
| Tracker (`track`, `trackPageView`, `identify`) | `client/shared/analytics/analytics.ts`, built by `create-analytics.ts` |
| Sink list: edit this to add, remove or replace a tool | `client/shared/analytics/sinks.ts` |
| Sinks | `client/shared/analytics/sinks/` (`yandex-metrika-sink.ts`, `debug-sink.ts`) |
| Browser context (path, build id, viewport, first-touch UTM) | `client/shared/analytics/browser-environment.ts` |
| Page views | `components/analytics/analytics-page-views.tsx`, mounted in `app/layout.tsx` |
| Identity and flags | `components/analytics/analytics-identity.tsx`, fed by `app/_components/analytics-identity-loader.tsx` (server) inside the `(chat)` and `subscription` layouts; the `(auth)` layout mounts it without flags |
| Flags read on the server | `server/analytics-flags.ts` (`readAnalyticsFlags`) |
| Metrika counter | `components/yandex-metrika.tsx`, id in `client/shared/analytics/yandex-metrika-config.ts` |

## Rules

- Names are `object_action`, snake_case, past tense, at most 64 characters.
- Props are flat (string, number, boolean). No personal data: no email, message
  text or file names.
- The catalogue's strictness is compile-time only (TypeScript): nothing
  validates props at runtime until the stage 3 endpoint.
- `track()` never throws and never awaits. A failing sink is logged once through
  `clientLog.error` and the others still run.
- Every event carries `context`: `flags`, `buildId`, `viewport`, first-touch
  `utm`.

## Event catalogue

| Event | Props |
|---|---|
| `signup_cta_clicked` | `placement` |
| `signup_completed` | none |
| `signup_failed` | `reason` |
| `login_completed` | none |
| `email_verified` | none |
| `message_sent` | `modelId`, `mode` (`text` / `image` / `video`), `isFirstInChat`, `hasAttachments` |
| `paywall_shown` | `surface` (`quota_dialog` / `spend_banner`), `threshold?` |
| `paywall_cta_clicked` | `surface` |
| `checkout_started` | `kind` (`subscription` / `topup`), `planCode?`, `amountMinor?` |
| `checkout_widget_opened` | `kind` |
| `checkout_abandoned` | `kind` |
| `payment_failed` | `kind`, `stage` (`widget` / `poll`), `failureCode?` |
| `payment_succeeded` | `kind`, `amountMinor`, `currencyCode` |

The schemas exist; call sites are added in stage 2.

## How to add an event

1. Add a strict zod schema to `analyticsEventSchemas` in `core/analytics/events.ts`.
2. Call `track("name", props)` (import from `@/client/shared/analytics/analytics`).
3. Add the row to the table above. In Metrika, create the goal by hand.

## How to add or replace a sink

Write a `createXSink(): AnalyticsSink` in `client/shared/analytics/sinks/` (a
`name`, `track`, optionally `page` and `identify`; every browser dependency
injected or guarded) and list it in `client/shared/analytics/sinks.ts`. Removing
a tool is deleting its line there.

## How flags reach events

The `(chat)` and `subscription` layouts render `AnalyticsIdentityLoader` inside
`<Suspense>`; it calls `readAnalyticsFlags()` and passes the result to
`AnalyticsIdentity`, which calls `identify({ userId, flags })` once the session
is known. Flags live in the tracker's memory for the tab and go into every later
event's context. Pages outside those two layouts keep the flags of the last
`identify` for the same user: the `(auth)` layout mounts `AnalyticsIdentity`
without flags and does not clear them. An `identify` with another user id
resets the flags first, so they never carry over between users. The root layout
reads nothing on the server, so marketing pages stay static.

## Page views

`AnalyticsPageViews` (root layout) reports every pathname change. A path equal
to the previous one is ignored, and `/chat` to `/chat/<id>` (a new chat getting
its id on the first message, `history.replaceState`) is not a page view
(`client/shared/analytics/page-identity.ts`); every other change is.

## Yandex Metrika

- The goal identifier is the event name. Goals are created by hand in Metrika
  as "JavaScript event" goals and count only from their creation.
- Event props go in as goal params, flags as `flag_<name>`; flags are also user
  params next to `UserID`.
- The counter is mounted only when `VERCEL_ENV === "production"`; elsewhere
  `window.ym` is absent and the sink does nothing.
- The first page is reported by the counter's `init`; every later navigation is
  sent as a `hit` (SPA) with origin + pathname and no query string, on purpose:
  no query data leaves the site through hits. The title Metrika records for a
  hit is whatever `document.title` is at that moment.
- A small inline script (`beforeInteractive`) defines the `ym` queue and queues
  `init` before hydration, so calls from the first effects are queued too;
  `tag.js` loads after `load` and takes over the queue.
- `setUserID` sends the internal user UUID to Metrika, which ties Webvisor
  recordings and goals to that id.

## New feature checklist

- Add its events to the catalogue.
- If it is behind a user-targeted flag, add the flag to `readAnalyticsFlags`.
- Note the release date, to compare before and after.

## Testing

Playwright creates `window.__gipitiAnalytics = []` with `addInitScript`; the
debug sink pushes every track, page and identify entry into it.

## Stages

1. Core and Metrika (this layer).
2. Funnel call sites, `TrackedLink`, e2e test.
3. First-party sink, `POST /api/v1/journal`, table `AnalyticsEvent`.
4. Funnel page in `../admin-dashboard`.
5. Events for other flows.
