# Home page A/B test: `landing_v2`

Old home page against the new one, half of new visitors each. The rules under
"How the test is read" are fixed before the start and do not change while it
runs.

## How it works

- Both pages are static: the old one at `/` (`app/(marketing)/page.tsx`), the
  new one at `/landing-v2` (`app/(landing)/landing-v2/`). `proxy.ts` rewrites
  `/` to the new one for its half, so the address stays `/`. A direct request
  to `/landing-v2` is redirected to `/`.
- The flag `isNewLandingEnabled` (`server/flags.ts`, default off) is asked with
  `visitor.id`, the `gipiti_aid` cookie. On the first visit the proxy makes the
  id before it asks, so the first and later views agree. Full loads, the client
  router's fetches and prefetches are all answered the same way.
- The old page is served, and the flag not asked, for: search robots, link
  previewers and automated browsers (`server/experiments/is-crawler.ts`, by user
  agent), a request with no id that is not a page load, and `HEAD`.
- A flag that errors or takes more than 1000 ms also means the old page, logged
  once per server instance (the flags library adds its own line per failed
  read).
- Both kinds of page the split did not choose are marked, see "Pages the split
  did not choose".
- A signed-in visitor goes from `/` to `/chat` as before. With a preview they
  see it only when the browser loads the page; the app's own navigations to `/`
  («Новый чат», the logo) still end in `/chat`.
- The Russian nginx proxy does not cache `/`: HTML and Markdown differ correctly
  and `x-vercel-cache` and `age` come from Vercel (checked 2026-12-29).
- `Accept: text/markdown` still returns the Markdown view of the home page.
- Each home page records `experiment_viewed { experiment: "landing_v2",
  variant, isForced, isFallback }` once per page view (`LandingExposure`,
  `components/experiments/landing-exposure.tsx`), after setting the variant, so
  later events of the tab carry `context.experiments.landing_v2`.

## What each page records

Both: `experiment_viewed`, `section_viewed` (`page: "home"` or `"home_v2"`),
`page_engaged`, `faq_opened`, `signup_cta_clicked`. The new page also
`landing_prompt_submitted`, `landing_example_used`, `landing_calculator_used`.
The event table is in `docs/analytics.md`. `pricing`, `faq`, `cta`, `footer`
and `hero` name the same blocks on both pages.

The new page keeps what a visitor typed for the chat after sign-up
(`lib/chat/landing-draft.ts`, `sessionStorage`); the old one has no field. The
text is in no event, and the field is hidden from Webvisor.

## Pages the split did not choose

The old page is also what a visitor gets when the flag was not asked or gave no
answer. Counting those as "old" would add visitors to one half only, so the
proxy marks such an answer with the script-readable cookie
`gipiti_landing_fallback` (value `not_asked` or `flag_failed`, 5 minutes, as long
as the client router keeps the page it fetched; cleared by the next answer the
flag gives). The exposure then has `isFallback: true` and `fallbackReason`, sets
no `experiments.landing_v2` on later events, and **is left out of the analysis
entirely**: it is neither a first exposure nor a variant seen. Later exposures of
the same visitor are not marked and count as usual.

Count the failures (also during the test; a rising share is a breakage):

```sql
SELECT date_trunc('day', created_at) AS day,
       count(*) FILTER (WHERE props->>'fallbackReason' = 'flag_failed') AS failed,
       count(*) AS exposures
FROM "AnalyticsEvent"
WHERE name = 'experiment_viewed' AND NOT (props->>'isForced')::boolean
GROUP BY 1
ORDER BY 1;
```

This counts exposures, so a failed read whose page never ran its scripts is not
in it; the server log line `[landing] the flag could not be read` shows that
failures happen, once per instance.

A flag that does not exist is a failed read too. `isNewLandingEnabled` exists
and is off in every environment, so reads answer "old".

## Preview

Works for anyone who knows the link, signed in or not, for 24 hours:

| Link | Shows |
|---|---|
| `https://gipiti.ru/?landing=new` | the new page |
| `https://gipiti.ru/?landing=old` | the old page |
| `https://gipiti.ru/?landing=auto` | ends the preview |

The proxy keeps the choice in `gipiti_landing` (httpOnly) and a script-readable
twin, `gipiti_landing_forced`, which is how a static page knows to mark its
exposure `isForced`. A value forced with the Flags Explorer override is **not**
marked: do not use it on production while the test runs.

Adding a user id to the flag's targets in the dashboard has **no effect on
`/`**: the flag is only asked for visitors who are not signed in, with their
`visitor.id`. Preview with the link.

## Commands

**Run them only after the owner's explicit yes.** All use
`--project gipiti-chat-app --scope riabkov-team`.

Read "Starting, stopping and T0" first. Once, before the start (the flag itself
already exists):

```bash
# The entity the split buckets by.
vercel flags entities create visitor --attribute id:string --project gipiti-chat-app --scope riabkov-team
```

Start, 50/50:

```bash
vercel flags split isNewLandingEnabled --environment production --by visitor.id --default-variant false --weight false=50 --weight true=50 --project gipiti-chat-app --scope riabkov-team
```

Change the shares: the same command with other weights. Changing them during the
test moves visitors between pages and spoils it, so it is for a breakage only.

Stop (everyone gets the old page; the split is kept):

```bash
vercel flags set isNewLandingEnabled --environment production --variant false --project gipiti-chat-app --scope riabkov-team
```

Resume the kept split:

```bash
vercel flags targeting enable isNewLandingEnabled --environment production --project gipiti-chat-app --scope riabkov-team
```

Give everyone the new page: the `set` command with `--variant true`.

## Starting, stopping and T0

**T0 (UTC): not set, the test has not started.**

`T0` is the moment the split is confirmed live. It is written here, and every
visitor with any exposure before it is excluded: otherwise returning visitors
would drop out of the new half only, having seen the old page before.

The flags library can answer from definitions bundled into the deployment. On a
Vercel build with pnpm it fetches the flag definitions once and embeds them
(`@vercel/flags-core` 1.7.0 reads `@vercel/flags-definitions`; Vercel's page
"Vercel Flags core SDK", "Embedded definitions", read 2026-12-29). At run time it
tries the stream, then polling, and only then the embedded copy. So a deployment
built before the split may answer "off" for part of the visitors when the stream
fails. Hence, to start:

1. Create the `visitor` entity and set the split (commands above).
2. Redeploy production, so that the embedded definitions hold the split.
3. Check a few fresh visitors: about half must get the new page.

   ```bash
   for i in $(seq 20); do
     curl -s -H 'user-agent: Mozilla/5.0' -H 'accept: text/html' \
       https://gipiti.ru/ | grep -q 'Все нейросети' && echo new || echo old
   done | sort | uniq -c
   ```

4. Write `T0` above.

A stop followed by a resume, and any change of the shares, begins a new test with
a new `T0` (and the same steps, redeploy included). A stop also needs the
redeploy, or the embedded copy can keep serving the new page.

## Speed and guards

Production build on a developer machine, `/?landing=old` against `new`, 390 px at
dpr 3, mobile user agent, 4x slower CPU, 1.6 Mbit/s, 150 ms latency, cache off,
five runs each, medians, measured 2026-12-29:

| | old | new |
|---|---|---|
| LCP | 1.36 s (the heading) | 1.41 s (the picture in the app window) |
| CLS | 0.000 | 0.000 |
| Transferred | 1203 kB | 507 kB |

Up to 440 px wide the new page takes a crop of that picture
(`mountain-lake-cabin-phone.avif`, the middle 4:3 the window shows); change both
files together.

The proxy: a warm flag read adds about 0.1 ms to `/`. The first read of a fresh
server took 255 to 452 ms, which is why the cap is 1000 ms.

During the test both pages send `page_speed_measured` and
`page_error_occurred` with `context.experiments.landing_v2`, and client error
logs carry `landingVariant`.

## How the test is read

**Main metric.** The share of new visitors who create an account within 7 days of
their first exposure. A visitor is a `gipiti_aid`
(`AnalyticsEvent.anonymous_id`); the account is joined through
`User.signup_anonymous_id`. An exposure counts from `T0` on, and only if it was
chosen by the split (not `isForced`, not `isFallback`).

**Who is analysed.** Visitors whose first counted exposure is at least 7 days
before the end. Excluded:

- visitors with any exposure before `T0`;
- visitors who saw both variants (by any exposure that is not `isFallback`,
  previews included);
- testers: a visitor tied to a tester's account;
- visitors who already had an account: one created before the first exposure and
  tied to the visitor by `signup_anonymous_id` or by any event with a
  `user_id`. Signing in happens after the page is seen, so the result is reported
  **both with and without** this exclusion (`main` and `with_existing_accounts`).

An account with `signup_bonus_withheld_reason` does not exclude its visitor: the
visitor stays in the denominator and counts as not converted. Dropping them would
punish the half that converts more.

**Secondary.** First message, verified email, return after 1 and after 7 days,
bonus spent per active account. Payments are shown and do not decide.

**Guards.** Page errors, form errors, load speed.

**Length.** At least 28 days and at least 500 sign-ups from the home page.

**Sample ratio check.** On visitors before the exclusions that depend on later
behaviour (`old_exposed` against `new_exposed`): if the split differs from 50/50
with p < 0.001 (`sample_ratio_z` beyond ±3.29), the result is not trusted until
the cause is found. An exposure is recorded only after the page's scripts run, so
a slower page loses slow phones.

**Decision**, by the 95% interval of the ratio new/old of the main metric (on the
logarithm of the ratio):

- wholly above 1: the new page;
- wholly below 1: the old page;
- otherwise the new one if the lower bound is at least 0.90 (not worse than −10%
  relative);
- if that is not proven, two more weeks, then the owner decides.

What this can show: at 500 sign-ups the interval is about ±17 to 18% relative.
«Not worse than −10%» is therefore reached only if the new page measures about
+7% or more, and two equal pages will most likely end with the owner's decision.

**Early stop** only on a breakage or a halving of sign-ups.

## The query

Run by `server/modules/analytics/__integration__/landing-experiment-query.integration.test.ts`
from this document, on seeded rows that cover each exclusion.

```sql
-- landing_v2 main metric. $1 = T0, $2 = end of the test (UTC timestamps).
WITH params AS (
  SELECT $1::timestamp AS t0, $2::timestamp AS t_end
),
exposure AS (
  SELECT anonymous_id,
         created_at,
         props->>'variant' AS variant,
         (props->>'isForced')::boolean AS is_forced,
         (props->>'isFallback')::boolean AS is_fallback
  FROM "AnalyticsEvent"
  WHERE name = 'experiment_viewed'
    AND props->>'experiment' = 'landing_v2'
    AND anonymous_id IS NOT NULL
),
-- Seen before T0 in any way: a returning visitor, out of both halves.
early AS (
  SELECT DISTINCT anonymous_id FROM exposure, params WHERE created_at < t0
),
-- One row per visitor: the first page the split chose.
first_exposure AS (
  SELECT DISTINCT ON (anonymous_id) anonymous_id, variant, created_at AS first_at
  FROM exposure, params
  WHERE created_at >= t0
    AND created_at < t_end
    AND NOT is_forced
    AND NOT is_fallback
    AND anonymous_id NOT IN (SELECT anonymous_id FROM early)
  ORDER BY anonymous_id, created_at
),
saw_both AS (
  SELECT anonymous_id
  FROM exposure, params
  WHERE created_at >= t0 AND created_at < t_end AND NOT is_fallback
  GROUP BY anonymous_id
  HAVING count(DISTINCT variant) > 1
),
-- Every account a visitor is tied to: made by them, or signed in to.
visitor_account AS (
  SELECT signup_anonymous_id AS anonymous_id, created_at, is_tester
  FROM "User"
  WHERE signup_anonymous_id IN (SELECT anonymous_id FROM first_exposure)
  UNION ALL
  SELECT event.anonymous_id, account.created_at, account.is_tester
  FROM "AnalyticsEvent" AS event
  JOIN "User" AS account ON account.id = event.user_id
  WHERE event.anonymous_id IN (SELECT anonymous_id FROM first_exposure)
),
measured AS (
  SELECT visitor.variant,
         EXISTS (
           SELECT 1 FROM visitor_account AS tie
           WHERE tie.anonymous_id = visitor.anonymous_id
             AND tie.created_at < visitor.first_at
         ) AS had_account,
         EXISTS (
           SELECT 1 FROM "User" AS account
           WHERE account.signup_anonymous_id = visitor.anonymous_id
             AND account.created_at >= visitor.first_at
             AND account.created_at < visitor.first_at + interval '7 days'
             AND account.signup_bonus_withheld_reason IS NULL
         ) AS is_converted
  FROM first_exposure AS visitor, params
  WHERE visitor.first_at <= t_end - interval '7 days'
    AND visitor.anonymous_id NOT IN (SELECT anonymous_id FROM saw_both)
    AND visitor.anonymous_id NOT IN (
      SELECT anonymous_id FROM visitor_account WHERE is_tester
    )
),
analysed AS (
  SELECT 'main' AS analysis, variant, is_converted
  FROM measured WHERE NOT had_account
  UNION ALL
  SELECT 'with_existing_accounts', variant, is_converted FROM measured
),
counted AS (
  SELECT analysis,
         count(*) FILTER (WHERE variant = 'old') AS old_visitors,
         count(*) FILTER (WHERE variant = 'old' AND is_converted) AS old_converted,
         count(*) FILTER (WHERE variant = 'new') AS new_visitors,
         count(*) FILTER (WHERE variant = 'new' AND is_converted) AS new_converted
  FROM analysed
  GROUP BY analysis
),
-- For the sample ratio check: before anything that depends on later behaviour.
exposed AS (
  SELECT count(*) FILTER (WHERE variant = 'old') AS old_exposed,
         count(*) FILTER (WHERE variant = 'new') AS new_exposed
  FROM first_exposure
),
compared AS (
  SELECT counted.*,
         (new_converted::float / NULLIF(new_visitors, 0))
           / NULLIF(old_converted::float / NULLIF(old_visitors, 0), 0) AS ratio,
         sqrt(
           1.0 / NULLIF(new_converted, 0) - 1.0 / NULLIF(new_visitors, 0)
           + 1.0 / NULLIF(old_converted, 0) - 1.0 / NULLIF(old_visitors, 0)
         ) AS log_ratio_error
  FROM counted
)
SELECT analysis,
       old_visitors::int,
       old_converted::int,
       new_visitors::int,
       new_converted::int,
       ratio::float,
       exp(ln(NULLIF(ratio, 0)) - 1.96 * log_ratio_error)::float AS ratio_low,
       exp(ln(NULLIF(ratio, 0)) + 1.96 * log_ratio_error)::float AS ratio_high,
       old_exposed::int,
       new_exposed::int,
       ((new_exposed - old_exposed)
         / sqrt(NULLIF(old_exposed + new_exposed, 0)))::float AS sample_ratio_z
FROM compared, exposed
ORDER BY analysis;
```

## After the decision

Remove the losing page, the flag, the landing branch of `proxy.ts`,
`lib/experiments/` and the exposure in a separate change.
