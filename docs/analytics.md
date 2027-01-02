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
| Sinks | `client/shared/analytics/sinks/` (`yandex-metrika-sink.ts`, `first-party-sink.ts`, `debug-sink.ts`) |
| Browser context (path, build id, viewport, first-touch UTM) | `client/shared/analytics/browser-environment.ts` |
| Page views | `components/analytics/analytics-page-views.tsx`, mounted in `app/layout.tsx` |
| Identity and flags | `components/analytics/analytics-identity.tsx`, fed by `app/_components/analytics-identity-loader.tsx` (server) inside the `(chat)`, `account` and `subscription` layouts; the `(auth)` layout mounts it without flags |
| Flags read on the server | `server/analytics-flags.ts` (`readAnalyticsFlags`) |
| Visit (session id, entry path, referrer host) | `client/shared/analytics/session.ts` |
| Time and scroll per page view, seen sections | `page-engagement.ts`, `section-watcher.ts` beside it; `components/analytics/section-views.tsx` |
| Anonymous browser id (cookie `gipiti_aid`, set by `proxy.ts`) | `lib/analytics/anonymous-id-cookie.ts` |
| Ingest and store | `server/api/v1/journal/`, `server/modules/analytics/`, table `AnalyticsEvent` |
| Metrika counter | `components/yandex-metrika.tsx`, id in `client/shared/analytics/yandex-metrika-config.ts` |

## Rules

- Names are `object_action`, snake_case, past tense, at most 64 characters.
- Props are flat (string, number, boolean). No personal data: no email, message
  text or file names.
- In the browser the catalogue's strictness is compile-time only (TypeScript);
  `POST /api/v1/journal` checks every event at runtime and drops what fails.
- While the browser prerenders a page nothing is sent and no view starts; it
  begins on activation (`whenPageActivated`, `prerender.ts`, also for code that
  must not run for an unseen page, such as an experiment exposure).
- `track()` never throws and never awaits. A failing sink is logged once through
  `clientLog.error` and the others still run.
- Every event carries `context`: `flags`, `buildId`, `viewport`, first-touch
  `utm`, `referrerHost` (an outside site only), `entryPath` (the first path of
  the visit) and `experiments` (name to variant, from
  `setExperiment(name, variant)`) and `sequence` (grows within a tab, orders
  records of one instant). The server adds `country`.

## Event catalogue

| Event | Props | Where it fires |
|---|---|---|
| `page_viewed` | `viewId` | every page view, and again when a page returns from the back/forward cache (Metrika's `hit` too); written by the first-party sink from `trackPageView` |
| `page_engaged` | `viewId`, `scrollPercent` (0 / 25 / 50 / 75 / 100), `activeSeconds` (visible time, capped at 1800) | `AnalyticsPageViews`: when the page is hidden, left or closed, with the totals of the view so far, only if they grew. **Several rows per view: take the maximum per `viewId`.** Never sent to Metrika |
| `section_viewed` | `page`, `section` | `SectionViews`: half of a `[data-section]` visible, or filling half of the viewport, for 1 s; once per section and page view (a return from the back/forward cache is a new view). Mounted by `SiteExperiment` on every ready page of the public site test. `page` is the kind of page (`toAnalyticsPageId`, `lib/experiments/analytics-page-id.ts`): `home`, `models`, `model` (a section or a model's landing), `blog`, `article`, `developers`, `developers_docs`, `legal_*`, `login`, `register`, `forgot_password`, `reset_password`, with `_v2` for the new version. The event's `path` says which page. `header` of the new site is sticky, so it is seen on every view |
| `page_speed_measured` | `lcpMs`, `inpMs` (absent without an interaction), `cls` | the test's guards (`SiteExperiment`, `components/experiments/`) on every ready page of the public site test, once per view: the latest values when the visitor leaves the page or hides the tab, whichever is first. Only for a view that was a document load; not sent if no LCP was measured |
| `page_error_occurred` | `kind` (`error` / `rejection`) | The same guards: an uncaught error or rejection on such a page, at most 3 per view. No message text. Errors before hydration are missed |
| `signup_started` | none | the first input in the register form, once per mount (a browser autofill counts) |
| `experiment_viewed` | `experiment`, `variant`, `isForced`, `isFallback`, `fallbackReason` (`flag_failed` / `not_asked`, only with `isFallback`) | `SiteExperiment`, mounted by the layouts of the old and new public pages, once per page view of a ready page (`docs/experiments/landing-v2.md`) |
| `landing_prompt_submitted` | `task` (`text` / `image` / `video` / `file` for a tab, `contract` / `picture` / `clip` / `letter` / `search` for an example), `isEdited` (the text is not one the page wrote) | the field's own button on the new home page (`client/shared/analytics/landing-events.ts`); not for an empty field, not for the page's other sign-up links. **The text is never sent** |
| `landing_example_used` | `example` (`tab_text` / `tab_image` / `tab_video` / `tab_file`, or an example id) | a press on a task tab, or on «Сделать так же», on the new home page |
| `landing_calculator_used` | none | the first slider move of a page view on the new home page |
| `faq_opened` | `page` (as in `section_viewed`), `question` (a stable id: on the home pages `HomeFaqItem.id`, where `payment` and `cancel_subscription` mean the same on both; on model and developers pages `q1`, `q2`, … by place; on `/app`, page `app`, `no_store` / `updates` / `same_account` / `verify_file` / `permissions` / `install_fails` / `delete_account` / `iphone`) | every opening of a question on a home, model or developers page, old or new, and on `/app` |
| `app_page_viewed` | `variant` (`desktop` / `android` / `ios` / `in_app` / `update` / `unavailable`), `isFromApp` (`?from=app`) | `DeviceSwitch` (`components/app-page/device-switch.tsx`), once per view of `/app`, after the browser has had its say (iPad, Telegram) |
| `app_download_clicked` | `file` (`arm64` / `armv7`), `placement` (`hero` / `steps` / `retry`) | a press on a download link of `/app` (`components/app-page/download-state.tsx`) |
| `account_section_opened` | `section` (`subscription` / `spending` / `invite` / `memory` / `integrations` / `api_keys` / `security` / `app` / `help`) | a press on a row of the account's section list (`app/account/_components/section-nav.tsx`) |
| `integration_requested` | none, never the typed name | `useIntegrationRequest` (`app/account/integrations/_components/use-integration-request.ts`), after `POST /me/integration-requests` succeeded |
| `signup_cta_clicked` | `placement` | `TrackedLink` (`components/analytics/tracked-link.tsx`) on every `/register` link of `components/landing/*` and `components/models/*`; `onClick` of the `<a>` in `components/blog/blog-cta.tsx`. Placements: `landing_nav`, `landing_mobile_menu`, `landing_hero`, `landing_pricing`, `landing_cta`, `landing_benefits`, `landing_features`, `landing_footer`, `models_hero`, `models_type_hero`, `models_cta`, `model_landing_hero`, `model_landing_cta`, `developers_hero`, `developers_cta`, `blog_cta`, `referral_landing` |
| `referral_link_copied` | none, never the link | `InviteLinkCard` (`app/account/invite/_components/invite-link-card.tsx`), once the link reached the clipboard |
| `referral_link_shared` | `channel` (`system` / `telegram` / `vk` / `email`) | `share-actions.tsx` beside it: `system` after `navigator.share` resolved, the others on the press of the link |
| `referral_landing_viewed` | none, never the code | `app/i/[code]/_components/landing-viewed.tsx`, once per view of the invitation |
| `sign_in_provider_clicked` | `provider` (`yandex` / `vk`) | a press on a button of a sign-in service on `/login` or `/register` (`app/(auth)/_components/external/provider-buttons.tsx`) |
| `signup_completed` | `method` (`email` / `yandex` / `vk`) | email: `register-form.tsx`, effect on the action result (`status: "success"`). A service: the next page load after its new account (`client/shared/analytics/track-sign-in-result.ts`) |
| `signup_failed` | `reason`, `method` | email: the same effect, any other status except `idle` / `in_progress` (`user_exists`, `rate_limited`, `disposable_email`, `invalid_data`, `failed`). A service: a return refused (`unavailable`, `signup_closed`, `rate_limited`, `disposable_email`, `expired`) on the page load that follows, also for a person who only meant to sign in, or the same end on the code and address pages. A cancel at the service is not counted |
| `login_completed` | `method` (`email` / `yandex` / `vk`) | email: `login-form.tsx`, the success effect. A service: the next page load after a sign-in to an existing account |
| `email_verified` | none | `verify-email-client.tsx`, `verifyState.status === "success"` (not `already_verified`) |
| `message_sent` | `modelId`, `mode` (`text` / `image` / `video`), `isFirstInChat`, `hasAttachments` | `useSettledSend` (`components/use-settled-actions.ts`) via `onMessageSend` from `components/chat.tsx`; props from `buildMessageSentProps` |
| `questions_shown` | `questionCount` | the question card (`components/questions/question-card.tsx`) on screen; once per message and tab (`trackOnce`) |
| `questions_answered` | `questionCount`, `skippedCount`, `hasOwnAnswer`, never the texts | `useQuestionAnswers`, when the card sends; the answer is also a `message_sent` |
| `questions_dismissed` | `questionCount` | the card's ✕ or Esc (`use-pending-questions.ts`) |
| `project_created` | `template` (`empty` / `coursework` / `blog` / `legal`) | `useCreateProject` (`components/projects/hooks/use-create-project.ts`), after `POST /projects` of the projects section succeeded |
| `chat_moved_to_project` | `direction` (`in` / `out` / `between`) | `ChatMovesProvider` (`contexts/chat-moves-context.tsx`), after `PATCH /chats/{chatId}` with a project succeeded. A project picked for a chat that is not sent yet is not a move |
| `project_chat_started` | none | `ChatProjectProvider` (`contexts/chat-project-context.tsx`), when the server takes the first message of a chat that has a project; once per chat and tab (`trackOnce`) |
| `project_file_added` | `kind` (`pdf` / `docx` / `text` / `other`), never the name | `useProjectUploads` (`components/projects/home/hooks/use-project-uploads.ts`), after `POST /projects/{projectId}/files` of the project page succeeded |
| `memory_fact_added` | `scope` (`account` / `project`) | `useMemoryActions` (`components/memory/hooks/use-memory-actions.ts`), after the POST of a fact written by hand succeeded. Writing anew a fact that vanished while being edited is not counted |
| `memory_fact_edited` | `scope` (the memory the fact was in), `isMoved` | the same hook, after a save that changed something succeeded. The undo of a move sends nothing |
| `memory_fact_forgotten` | `scope`, `origin` (`chat` / `user`) | the same hook, once the delete was sent and succeeded, so an undone forget is never counted. `origin: chat` is the signal of a wrongly remembered fact (a fact the user has edited counts as `user`). A delete sent as the page closes may go unreported |
| `memory_cleared` | `scope` | the same hook, after the memory was cleared |
| `memory_switched` | `scope`, `isEnabled` | the same hook, after the switch was saved |
| `answer_steps_opened` | `isWorking` (opened while the model still works, or after), never the texts or addresses | `useStepsWindow` (`components/answer-steps/use-steps-window.ts`), once per opening of the window «Ход ответа» (`chat.answerSteps`) |
| `retention_offer_shown` | none | the window that cancels a subscription (`app/account/subscription/`), once per opening with the discount offer in it |
| `retention_offer_accepted` | none | the same window, when `POST /me/subscription/discount` answered `accepted`, or `already_accepted` to a repeat after an attempt with no answer |
| `subscription_cancelled` | `hadOffer` (the window offered the discount) | the same window, after every successful cancel |
| `paywall_shown` | `surface` (`quota_dialog` / `spend_banner` / `window`), `threshold?`, `offer?` (`email_bonus`: the dialog offers the bonus for confirming the email). With `window`: `trigger` (`threshold_50` / `threshold_75` / `balance_empty` / `visit` / `banner`), `showNumber` (which opening in this browser, from 1), `spentPercent` | `onQuotaExceeded` in `components/chat.tsx` (not when the window takes the refusal); `hooks/use-spend-banner.ts` (through `trackOnce`, key epoch + threshold); `components/paywall/paywall-provider.tsx`, once per opening of the window. An opening that only shows a payment (held as not confirmed, or recovered) shows no price: it sends neither `paywall_shown` nor `paywall_dismissed` and does not raise `showNumber` |
| `paywall_dismissed` | `trigger`, `showNumber` | the window closed on its offer, top-up or "no price" screen, so without a payment under way. Not sent in the preview |
| `paywall_cta_clicked` | `surface`, `cta?` (`top_up` / `confirm_email` from the quota dialog and the window, `subscribe` from the window), `trigger?` and `showNumber?` with `window` | the quota dialog buttons in `components/quota-dialog.tsx` (before the navigation or the sending of the code); the link in `components/composer/balance-spend-banner.tsx`; the buttons of the window (`components/paywall/`). In the window `top_up` is the press that opens the top-up level |
| `checkout_started` | `kind` (`subscription` / `topup`), `source?` (`paywall` / `purchase_page` / `account`: the screen that takes the payment; on all six checkout and payment events, absent only from tabs opened before it was added), `planCode?`, `amountMinor?` | start of `subscribe` in `use-payment.ts`; start of `submit` in `use-topup-flow.ts` |
| `checkout_widget_opened` | `kind`, `source?` | right after `openPaymentWidget` in both |
| `checkout_abandoned` | `kind`, `source?` | the user closed the widget: `onFail` with CloudPayments' reason `User has cancelled` (the reason is never sent), or `onComplete` with no success when neither `onSuccess` nor `onFail` ran. For SBP / T-Pay / SberPay the widget can close before the payment completes, so it may precede a `payment_succeeded` of the same attempt: read abandonment per attempt with that in mind |
| `payment_failed` | `kind`, `source?`, `stage` (`widget` / `poll`), `failureCode?` | widget `onFail` for any reason other than a cancel (`stage: "widget"`, no code: the reason is free text); subscription poll `failed` / `expired` (`stage: "poll"`, `failureCode` the intent's code or the outcome name; a `failed` or `expired` payment the widget had reported as paid is `payment_unconfirmed` instead). Top-up has no poll failure: its `failed` / `expired` are not final |
| `payment_unconfirmed` | `kind`, `source?` | the subscription poll ended `timed_out` (30 s without a confirmation), or `failed` / `expired` after the widget reported a payment. Nothing is sent when nobody reported a payment and the last answer was `pending`; the payment may still succeed through a late webhook, so it is not a failure. Once per intent and browser (`trackOnce`, `scope: "browser"`) |
| `payment_succeeded` | `kind`, `source?`, `amountMinor`, `currencyCode` | poll or recheck `succeeded` in `use-payment.ts` (also redirect recovery) and in the top-up poll (`use-topup-flow.ts`), `checkStatusOnce` (recheck, dropped-flow recovery); once per intent id and browser (`trackOnce`, `scope: "browser"`: a bank app returning into a new tab does not report twice) |

`payment_succeeded` on the client means "the browser saw the payment succeed".
The exact money facts stay in `Transaction`; the funnel counts payments from
there, not from this event.

An edited or regenerated message is not a `message_sent`; only a new user message
is. `blog_cta` and the quota dialog's `paywall_cta_clicked` fire right before a
full page load, so Metrika may lose some of them (our own beacon sink does not
have that problem).

`trackOnce(key, fire, { scope })` (`client/shared/analytics/track-once.ts`) guards an event
that an effect or a recovery path can repeat with a `sessionStorage` marker (`scope: "tab"`, the default) or a `localStorage` one (`scope: "browser"`); a
storage error means "fire anyway".

### Paywall funnel

Sign-up, half of the balance spent, window seen, button pressed, checkout
started, payment. The preview (`?paywall=`) sends no `paywall_*` events, but its
`checkout_*` and `payment_*` are real. The payment is counted from
`Transaction`, never from events. The cohort is the accounts created since the
flag was turned on for everyone (`:since`).

```sql
with cohort as (
  select id from "User"
  where created_at >= :since and is_tester = false
), events as (
  select user_id, name, props
  from "AnalyticsEvent"
  where user_id in (select id from cohort)
)
select
  (select count(*) from cohort) as signed_up,
  count(distinct user_id) filter (
    where name = 'paywall_shown' and (
      (props->>'threshold')::int >= 50 or (props->>'spentPercent')::int >= 50
    )
  ) as half_spent,
  count(distinct user_id) filter (
    where name = 'paywall_shown' and props->>'surface' = 'window'
  ) as saw_window,
  count(distinct user_id) filter (
    where name = 'paywall_cta_clicked' and props->>'surface' = 'window'
  ) as pressed,
  count(distinct user_id) filter (
    where name = 'checkout_started' and props->>'source' = 'paywall'
  ) as started_checkout
from events;
```

By the number of the showing (1, 2, 3 and later):

```sql
select
  least((props->>'showNumber')::int, 3) as show_number,
  name,
  count(distinct user_id) as accounts
from "AnalyticsEvent"
where created_at >= :since
  and name in ('paywall_shown', 'paywall_cta_clicked', 'paywall_dismissed')
  and props ? 'showNumber'
group by 1, 2
order by 1, 2;
```

Who paid, of those who pressed in the window:

```sql
select count(distinct charge.user_id) as paid
from "Transaction" charge
where charge.user_id in (
  select user_id from "AnalyticsEvent"
  where name = 'paywall_cta_clicked' and props->>'surface' = 'window'
    and created_at >= :since
)
  and charge.type in ('subscription_purchase', 'topup_purchase')
  and charge.created_at >= :since;
```

### The mobile app's events

Sent by the mobile app alone, to the same journal, never to
Metrika. The journal takes them only with a valid `X-Client-Platform`, and
takes no other names with it, so no report of the site or of its A/B test counts
them. Props hold no text, address, file name or link.

| Event | Props |
|---|---|
| `app_opened` | `isFirstOpen` |
| `app_auth_started`, `app_auth_completed` | `flow` (`login` / `signup`), `method` (`email` / `yandex` / `vk`) |
| `app_auth_failed` | `flow`, `method`, `reason` (a snake_case code) |
| `app_message_sent` | `modelId`, `mode` (`text` / `image` / `video`), `isFirstInChat`, `hasAttachments` |
| `app_answer_failed` | `code` (a snake_case code), `mode` |

## Metrika goals to create

One "JavaScript event" goal per event name except `page_viewed` and `page_engaged`, identifier = the name: `section_viewed`, `signup_started`, `experiment_viewed`, `landing_prompt_submitted`, `landing_example_used`, `landing_calculator_used`, `faq_opened`, `account_section_opened`, `integration_requested`,
`signup_cta_clicked`,
`sign_in_provider_clicked`, `signup_completed`, `signup_failed`, `login_completed`, `email_verified`,
`referral_link_copied`, `referral_link_shared`, `referral_landing_viewed`,
`project_created`, `chat_moved_to_project`, `project_chat_started`, `project_file_added`, `memory_fact_added`, `memory_fact_edited`,
`memory_fact_forgotten`, `memory_cleared`, `memory_switched`, `message_sent`, `questions_shown`, `questions_answered`, `questions_dismissed`, `answer_steps_opened`, `paywall_shown`, `paywall_dismissed`, `paywall_cta_clicked`, `checkout_started`,
`checkout_widget_opened`, `checkout_abandoned`, `payment_failed`,
`payment_unconfirmed`, `payment_succeeded`. A goal counts only from its creation.

## How to add an event

1. Add a strict zod schema to `analyticsEventSchemas` in `core/analytics/events.ts`.
2. Call `track("name", props)` (import from `@/client/shared/analytics/analytics`).
3. Add the row to the table above. In Metrika, create the goal by hand.

## How to add or replace a sink

Write a `createXSink(): AnalyticsSink` in `client/shared/analytics/sinks/` (a
`name`, `track`, optionally `page` and `identify`; every browser dependency
injected or guarded) and list it in `client/shared/analytics/sinks.ts`. Removing
a tool is deleting its line there.

## Our own store

`first-party-sink.ts` buffers events and sends them with `sendBeacon` (falling
back to a keepalive `fetch`) after 1 s, at 10 events, and when the page is
hidden or left, to `POST /api/v1/journal`. It is off for automated browsers
unless the test hook exists.

The endpoint takes at most 20 events and 16 KB, answers 204, and drops without
an error: unknown names, bad props, bots (by user agent), a batch with neither
a valid `gipiti_aid` (or the app's install id) nor a session, and batches past a limit (300 a minute per
address, 60 a minute per browser id; both fail-open). The account comes from the session, the browser
id from the `gipiti_aid` cookie (httpOnly, 400 days), `country` from the same
header as the sign-up geo (for a visitor behind our proxy it describes the
proxy). No IP address is stored. Paths lose the query string and the invite
code; of a query string only `utm_source`, `utm_medium` and `utm_campaign` are
stored (in `context.utm`, free text; a value with `@` is dropped).
`referrerHost` is read from `document.referrer` when a session starts on a page
load that is not a reload or a back/forward. `created_at` is the
server's receive time minus how long the event waited (0 to 60 s).

A request of the mobile app (a valid `X-Client-Platform`) differs: it is not
judged by its user agent (Android sends `okhttp`), its platform and version go
from the headers into `context.app` (never from the body),
`X-Client-Install-Id` (a uuid of the installation) is the browser id when there
is no cookie, and an event may be up to 24 hours old, because the app queues
them without a network.

`AnalyticsEvent` keeps 12 months; the `cleanup-payment-intents` cron deletes
older rows in batches and raises an ops alert when the last 24 hours brought
more than 200 000 rows (`ANALYTICS_DAILY_ALERT_THRESHOLD`). A web sign-up stores the browser id in
`User.signup_anonymous_id`, which joins an account to what its browser did
before it existed. The session id is kept per tab (`sessionStorage`) and renewed
after 30 idle minutes.

## How flags reach events

The `(chat)`, `account` and `subscription` layouts render `AnalyticsIdentityLoader` inside
`<Suspense>`; it calls `readAnalyticsFlags()` and passes the result to
`AnalyticsIdentity`, which calls `identify({ userId, flags })` once the session
is known. Flags live in the tracker's memory for the tab and go into every later
event's context. Pages outside those layouts keep the flags of the last
`identify` for the same user: the `(auth)` layout mounts `AnalyticsIdentity`
without flags and does not clear them. An `identify` with another user id
resets the flags first, so they never carry over between users. The root layout
reads nothing on the server, so marketing pages stay static.

## Page views

`AnalyticsPageViews` (root layout) reports every pathname change. A path equal
to the previous one is ignored, and `/chat` to `/chat/<id>` (a new chat getting
its id on the first message, `history.replaceState`) is not a page view
(`client/shared/analytics/page-identity.ts`); every other change is.

The path of an invite link carries a code that names the inviter, so
`/i/<code>` is reported as `/i` (`core/analytics/mask-invite-code.ts`; the journal masks it again on the server):
in page views and events, in the address and referrer that Metrika's `init`
sends for the first page, in Vercel Analytics and Speed Insights (`beforeSend`,
`components/analytics/vercel-analytics.tsx`) and in client error reports. On
«Пригласить друга» the link and the share buttons carry `ym-hide-content`, and
the buttons `ym-disable-tracklink`. What Webvisor records of a page's address
on its own is not covered.

## Yandex Metrika

- The goal identifier is the event name. Goals are created by hand in Metrika
  as "JavaScript event" goals and count only from their creation.
- Event props go in as goal params, flags as `flag_<name>`; flags are also user
  params next to `UserID`.
- An experiment variant is sent as `experiment_<name>`: with every goal, and
  once as visit params and user params, so reports can be split by variant.
- The counter is mounted only when `VERCEL_ENV === "production"`; elsewhere
  `window.ym` is absent and the sink does nothing.
- The first page is reported by the counter's `init`; every later navigation is
  sent as a `hit` (SPA) with origin + pathname and no query string, on purpose:
  no query data leaves the site through hits. The title Metrika records for a
  hit is whatever `document.title` is at that moment.
- A small inline script (`beforeInteractive`) defines the `ym` queue and queues
  `init` before hydration, so calls from the first effects are queued too;
  `tag.js` loads after `load` and takes over the queue.
- Webvisor records page text by default. It records nothing of a chat
  (`client/shared/analytics/webvisor-mask.ts`, started by the `(chat)` layout
  through `components/analytics/webvisor-mask.tsx`):
  - `ym-hide-content` is on `<body>` while a chat screen is open, so dialogs,
    menus, toasts and Next's inline data scripts are hidden too. An inline
    script sets it while the HTML is parsed. The layout's wrapper around the
    sidebar and the page carries it as well.
  - Metrika reads a node some time after it appeared, and a node that is
    already out of the page has no hidden ancestor. So every removed node gets
    the class itself (a removed text goes into a hidden `span`). On leaving the
    chat the class stays on `<body>` for one more tick, until React has taken
    the chat out of the page.
  - A clicked link gets `ym-disable-tracklink` before Metrika sees the click:
    the class counts only on the link itself. So Metrika no longer counts link
    clicks inside the chat.
  - The observer of removed nodes and the click listener (capture, on `window`)
    are installed once per page by the counter itself, before its tag is
    requested, so they come before Metrika's also after a client navigation
    into the chat. They act only while `<body>` has the class.
  - When a picture with `srcset` loads, Metrika sends the address the browser
    chose, unmasked. So the pictures of a chat have no `srcset`.
  - Only the `src` of `<img>` and `<video>` is masked, so the lightbox puts a
    video's address on `<video>`, not on `<source>`
    (`components/elements/lightbox-video.tsx`).
  - `title`, `alt`, `aria-label`, `placeholder`, `poster` and `data-*` are sent
    as they are, whatever hides the element. No text of the user goes into them:
    it is `sr-only` text, `aria-labelledby`, or a tooltip (`NameTooltip`), and
    message markup loses these attributes after it is cleaned.
  - Text fields carry `ym-disable-keys` (no keystrokes).
  - The server render's preload links of pictures are removed on start: Metrika
    sends a link's address as it is.
  - A download's temporary anchor never enters the page, because `download`
    holds the file name (`lib/download.ts`).
  - The click map stays on: it sends the path of tags, the place of the click
    and the page address, no text.
- Not covered: the address of the page and its title (the title of a chat page
  is fixed). The fence language of a code block (`data-language`) and footnote
  labels (`id`) stay readable.
- Outside the chat `ym-hide-content` is on: the memory fact row, both fact
  editors, the add form, project names on «Память», the name of a row in
  «Расходы» (a chat's title or a key's name), the form for a missing service on
  «Интеграции» (with its thank-you, which repeats the typed name) and the form
  for an access token of a service there; the text fields of these forms also
  carry `ym-disable-keys`.
- On every page the counter's init script puts `ym-hide-content` on all inline
  scripts at `load`, before the tag reads the page: Next's data scripts hold the
  page's props (chats, memory facts, project names), and Webvisor records the
  text of a script.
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
2. Funnel call sites, `TrackedLink`, e2e test (`tests/e2e/analytics.test.ts`).
3. First-party sink, `POST /api/v1/journal`, table `AnalyticsEvent` (done).
4. Funnel page in `../admin-dashboard`.
5. Events for other flows.
