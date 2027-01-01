# Public site A/B test: `site_v2`

The old public site against the new one, half of new visitors each. The question
is which site is better. The rules under "How the test is read" are fixed before
the start and do not change while it runs. (The file keeps the name it had when
the test was about the home page only, under `landing_v2`; that name is on a few
baseline rows and is not part of this test.)

## Which pages

`/`, `/models`, `/models/[slug]`, `/blog`, `/blog/[slug]`, `/developers`,
`/developers/docs`, `/legal/{offer,privacy,requisites,support}`, `/login`,
`/register`, `/forgot-password`, `/reset-password`, and `/login/confirm` and
`/login/email`, which finish a sign-in through a service
(`lib/experiments/site-pages.ts`).
Not `/blog/preview`, `/manage-subscription`, `/i/<code>`, the 404 page or the
app.

New versions are built section by section. `lib/experiments/ready-site-pages.ts`
lists the pages that have one; only those are switched and only those record an
exposure. **The test does not start until every page is listed.**

## Changes while the test runs

- The buttons «Яндекс ID» and «VK ID» come to `/login` and `/register` of both
  versions at once, from the same components, so the two halves stay comparable.
  Turned on for everyone on **2026-12-30 at 16:24 UTC**, both at once. The query
  below counts `/login/confirm` and `/login/email` as `other` in its `entry_*`
  rows; a visitor reaches them after `/login` or `/register`, so they are not a
  first exposure.
- **2026-12-31**: search texts, changed in both versions alike by the owner's
  decision, so that search improvements are not held back by the test: the title,
  description and Open Graph of `/`, the first paragraph of both home pages
  (worded differently in each version; the owner approved both),
  Russian spellings of model names on model and category pages, newer model names
  in the category titles and texts, and a new text on `/models/code`. Search
  traffic may shift from this date (the deploy): compare the halves with that in
  mind.
- **2026-12-31**: new examples (pictures, clips, their requests and captions) on
  photo and video model landings, in the data both versions read. Veo 3.1 got
  examples for the first time, so the new design also shows it on the video
  section page and in the model lists.
- **2026-12-31**: part two of the new examples, in the same data: clips for the
  video model landings that had none and new pairs on
  `/neiroset-dlya-ozhivleniya-foto`. More video models now have a picture in the
  new design's section page and model lists.
- Both footers, the old one and the new one, got the column «Задачи» with links
  to four landings by task (`/neiroset-dlya-foto`,
  `/neiroset-dlya-ozhivleniya-foto`, `/neiroset-dlya-video`,
  `/neiroset-dlya-prezentaciy`), at once, with the deploy of **2026-12-31**. The
  landings have one version, in the new design, for everyone: they are not in
  `SITE_PAGES`, report no exposure and are not switched by the flag. A visitor
  who enters through one and goes on to a page of the test is exposed there.
- **<дата слияния>**: both footers, the old one and the new one, got the link
  «Приложение» to `/app`, the page of the Android app, at once. The page has one
  version, in the new design, for everyone: it is not in `SITE_PAGES`, reports no
  exposure and is not switched by the flag. The old `/legal/*` pages have no
  footer, so the link is not on them: of the legal pages only the new version's
  have it, as with the «Задачи» links.

## How it works

- The new pages live under `app/(site-v2)/site-v2/`, mirroring the public
  addresses, and share their texts, metadata and JSON-LD with the old ones.
  `proxy.ts` rewrites a public address to the new page for its half, so the
  address stays. A direct request to `/site-v2/...` is redirected to the public
  address.
- The flag `isNewLandingEnabled` (`server/flags.ts`, default off) is asked with
  `visitor.id`, the `gipiti_aid` cookie, at most once per request. On the first
  visit the proxy makes the id before it asks, so the first and later views
  agree. Full loads, the client router's fetches and prefetches are all answered
  the same way, on every page of the test, so one visitor sees one site.
- A form posted by a page (`/login`, `/register`, `/forgot-password`,
  `/reset-password` run server actions on their own address) is answered by the
  version of the page it was submitted from, and the flag is not asked: the
  submit writes the version to the cookie `gipiti_form_version` (one minute;
  `components/experiments/form-version.tsx`). The answer to an action that sets
  the session carries the page rendered anew: the other version would replace
  the form and the sign-in would stay on it.
- The old page is served, and the flag not asked, for: search robots, link
  previewers and automated browsers (`server/experiments/is-crawler.ts`, by user
  agent) and a request with no id that is not a page load.
- Every real answer of the flag is remembered in the cookie `gipiti_site_split`
  (httpOnly, 24 hours, renewed by each page load). A read that errors or takes
  more than 1000 ms serves what is remembered, without a mark, so one failure
  does not move a visitor to the other site. Only with nothing remembered is it
  the old page, marked. A real answer always overrides the cookie, so stopping
  the test acts at once; the cookie is not written when the flag was not asked,
  and a preview neither reads nor writes it. A day is long enough for a
  returning visitor to keep their site through an outage and short enough that
  one after the test cannot bring the new site back for longer. A failed read is
  logged once per server instance (the flags library adds its own line). For
  10 seconds after a failed read the instance answers "failed" without asking,
  so an outage costs a request a second only now and then; the library goes on
  connecting in the background.
- A cold server instance waits 600 ms for the flags stream
  (`server/experiments/landing-flag-adapter.ts`; the library's default, 3000 ms,
  is past our cap) and then answers from the definitions bundled into the
  deployment, while the stream connects in the background. That answer counts as
  real, so see "Starting, stopping and T0" on why a change of the split needs a
  redeploy. A deployment without bundled definitions fails that read.
- Both kinds of page the split did not choose are marked, see "Pages the split
  did not choose".
- A signed-in visitor goes from `/` to `/chat` and from `/login`,
  `/forgot-password` and `/reset-password` to `/chat` as before. On `/models`,
  `/blog` and `/legal/*` they get their variant, and the session is not read.
  With a preview they see `/` only when the browser loads the page; the app's
  own navigations to `/` («Новый чат», the logo) still end in `/chat`.
- The Russian nginx proxy does not cache `/`: HTML and Markdown differ correctly
  and `x-vercel-cache` and `age` come from Vercel (checked 2026-12-29).
- `Accept: text/markdown` still returns the Markdown view of a page.
- Every page of the test records `experiment_viewed { experiment: "site_v2",
  variant, isForced, isFallback }` once per page view (`SiteExperiment`,
  `components/experiments/site-experiment.tsx`, mounted by the layouts of the
  old and the new pages), after setting the variant, so later events of the tab
  carry `context.experiments.site_v2`. The row's `path` is the page seen.

## What each page records

Every page of the test, both versions: `experiment_viewed`,
`page_speed_measured`, `page_error_occurred`, `section_viewed` for its
`[data-section]` blocks, and what it recorded before (`signup_cta_clicked`, …).
Home, model and developers pages also `faq_opened`; both home pages
`page_engaged`; the new one `landing_prompt_submitted`, `landing_example_used`,
`landing_calculator_used`. `page` names the kind of page, with `_v2` for the new
version (`lib/experiments/analytics-page-id.ts`). The event table is in
`docs/analytics.md`. `pricing`, `faq`, `cta`, `footer` and `hero` name the same
blocks on both home pages. A 404 records nothing.

The new home page keeps what a visitor typed for the chat after sign-up
(`lib/chat/landing-draft.ts`, `sessionStorage`); the old one has no field. The
text is in no event, and the field is hidden from Webvisor. No typed text,
email or password is ever a prop of an event.

## Pages the split did not choose

The old page is also what a visitor gets when the flag was not asked, or gave no
answer and nothing is remembered. Counting those as "old" would add visitors to one half only, so the
proxy marks such an answer with the script-readable cookie
`gipiti_landing_fallback` (value `not_asked` or `flag_failed`, 5 minutes, as long
as the client router keeps the page it fetched; cleared by the next answer the
flag gives). The exposure then has `isFallback: true` and `fallbackReason`, and
**is left out of the analysis entirely**: it is neither a first exposure nor a variant seen. Later exposures of
the same visitor are not marked and count as usual. With more pages asking the
flag, a cold server answers this way more often.

A fallback exposure sets no `experiments.site_v2` itself, but it does not take
away what an earlier exposure of the same tab set: later events of such a tab
still carry it.

Count the failures (also during the test; a rising share is a breakage):

```sql
SELECT date_trunc('day', created_at) AS day,
       count(*) FILTER (WHERE props->>'fallbackReason' = 'flag_failed') AS failed,
       count(*) AS exposures
FROM "AnalyticsEvent"
WHERE name = 'experiment_viewed'
  AND props->>'experiment' = 'site_v2'
  AND NOT (props->>'isForced')::boolean
GROUP BY 1
ORDER BY 1;
```

This counts only the failed reads with nothing remembered. It counts exposures,
so a failed read whose page never ran its scripts is not
in it; the server log line `[landing] the flag could not be read` shows that
failures happen, once per instance.

A flag that does not exist is a failed read too. `isNewLandingEnabled` exists
and is off in every environment, so reads answer "old".

## Preview

Works on every page of the test, for anyone who knows the link, signed in or
not, for 24 hours, and then holds for the whole site. The parameter is dropped
from the address, other parameters stay:

| Link | Shows |
|---|---|
| `https://gipiti.ru/?landing=new` | the new site |
| `https://gipiti.ru/?landing=old` | the old site |
| `https://gipiti.ru/?landing=auto` | ends the preview |

The proxy keeps the choice in `gipiti_landing` (httpOnly) and a script-readable
twin, `gipiti_landing_forced`, which is how a static page knows to mark its
exposure `isForced`. A value forced with the Flags Explorer override is **not**
marked: do not use it on production while the test runs.

A page that is not ready yet shows its old version under any preview. Signed-in
visitors are still sent from `/` and the auth pages to `/chat` (except `/` with
a preview, and `/register`).

Adding a user id to the flag's targets in the dashboard has **no effect**: the
flag is only asked with `visitor.id`. Preview with the link.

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

Stop (everyone gets the old site; the split is kept), and give everyone the new
site (the same with `--variant true`). **In this order**: first write the end
time in UTC here ("End time" below) and in the dashboard's `endUtc`, then run the
command, then redeploy production. Without an end time, returning visitors of
one half only would drop out of the analysis after the change, seen on the other
site.

```bash
vercel flags set isNewLandingEnabled --environment production --variant false --project gipiti-chat-app --scope riabkov-team
```

Resume the kept split:

```bash
vercel flags targeting enable isNewLandingEnabled --environment production --project gipiti-chat-app --scope riabkov-team
```

## Starting, stopping and T0

**T0 (UTC): 2026-12-29T17:36:00Z.** The split was set at 17:30:31 and production
was redeployed at 17:32:52. Twelve new browsers each saw one version on all five
pages, and the version of every real visitor so far is the one the library's
hash gives for their id (seed `1910739847`; 200,000 random ids split 49.8 to
50.2).

**End time (UTC): not set.**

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

1. Check that the dashboard reads `site_v2` (its copy of the query below, its
   guards on `context.experiments.site_v2`), and that every page is listed in
   `ready-site-pages.ts`. Then create the `visitor` entity and set the split
   (commands above).
2. Redeploy production, so that the embedded definitions hold the split.
3. Check in a browser. Scripts get Vercel's challenge (429) on these pages, then 403, so
   `curl` or a loop of headless browsers cannot count the shares; a `fetch` from
   an open page is not a page load and always gets the old one. In a new private window open `/`, `/models`, `/blog`,
   `/legal/offer` and `/register`: every page must be of one version. Repeat
   with new windows until both versions have been seen (about half each).
4. Write `T0` above **and** in the dashboard's `startUtc`
   (`../admin-dashboard/src/lib/experiment-config.ts`).

A stop followed by a resume, and any change of the shares, begins a new test with
a new `T0` (and the same steps, redeploy included, with the end time cleared).
The redeploy after a stop is needed, or the embedded copy can keep serving the
new page.

## Speed and guards

The home page. Production build on a developer machine, `/?landing=old` against `new`, 390 px at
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

During the test every page of it sends `page_speed_measured` (for the document
that was loaded) and `page_error_occurred` with `context.experiments.site_v2`,
and client error logs carry `siteVariant`.

## How the test is read

**Main metric.** The share of new visitors who create an account within 7 days of
their first exposure, on whatever page it was. A visitor is a `gipiti_aid`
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

**Split by entry page, required.** Search traffic landing on an article behaves
unlike traffic on the home page, so the result is always reported also by the
page of the first counted exposure: the `entry_*` rows (`home`, `models`,
`blog`, `developers`, `legal`, `auth`), with the same exclusions as `main`. They
explain the result and do not decide it.

**Secondary.** First message, verified email, return after 1 and after 7 days,
bonus spent per active account. Payments are shown and do not decide.

**Guards.** Page errors, form errors, load speed.

Form errors are `signup_failed` events. With the sign-in services on they also
hold a trip to a service that was refused or broke (not a cancel at the
service). Only an end on the code or address page is counted: a refusal
reported on the load of `/login` is sent before the variant of that page is set,
so the guard leaves it out. There a sign-in of an existing person cannot be told
from a sign-up. Read the guard by `props->>'method'`.

**Length.** At least 28 days and at least 500 sign-ups from the whole site,
counted over visitors with 7 full days (`old_converted + new_converted` of
`main`).

**Sample ratio check.** On visitors before the exclusions that depend on later
behaviour (`old_exposed` against `new_exposed`): if the split differs from 50/50
with p < 0.001 (`sample_ratio_z` beyond ±3.29), the result is not trusted until
the cause is found. An exposure is recorded only after the page's scripts run, so
a slower page loses slow phones.

**Two checkpoints.** The verdict is read only at them, on the data as of that
moment (the query with the checkpoint as `$2`), so it does not change between
them or after the last. The first is the later of `T0` + 28 days and the moment
the 500th counted sign-up entered the analysis (its visitor's first exposure
became 7 days old). The second is 14 days after the first. The dashboard computes
both (`../admin-dashboard/docs/metrics/experiments.md`).

**Decision**, by the 95% interval of the ratio new/old of the main metric (on the
logarithm of the ratio), in this order:

- sample ratio broken: no verdict;
- wholly above 1: the new site;
- wholly below 1: the old site;
- lower bound at least 0.90 (not worse than −10% relative): the new site;
- otherwise, at the first checkpoint two more weeks; at the second the owner
  decides.

A test ended during the extension is the owner's to decide; ended before the
first checkpoint it has not enough data.

What this can show: at 500 sign-ups the interval is about ±17 to 18% relative.
«Not worse than −10%» is therefore reached only if the new site measures about
+7% or more, and two equal sites will most likely end with the owner's decision.

**Early stop** only on a breakage or a halving of sign-ups.

## The query

Run by `server/modules/analytics/__integration__/site-experiment-query.integration.test.ts`
from this document, on seeded rows that cover each exclusion.

```sql
-- site_v2 main metric. $1 = T0, $2 = end of the test (UTC timestamps).
WITH params AS (
  SELECT $1::timestamp AS t0, $2::timestamp AS t_end
),
exposure AS (
  SELECT anonymous_id,
         created_at,
         path,
         props->>'variant' AS variant,
         (props->>'isForced')::boolean AS is_forced,
         (props->>'isFallback')::boolean AS is_fallback
  FROM "AnalyticsEvent"
  WHERE name = 'experiment_viewed'
    AND props->>'experiment' = 'site_v2'
    AND anonymous_id IS NOT NULL
),
-- Seen before T0 in any way: a returning visitor, out of both halves.
early AS (
  SELECT DISTINCT anonymous_id FROM exposure, params WHERE created_at < t0
),
-- One row per visitor: the first page the split chose.
first_exposure AS (
  SELECT DISTINCT ON (anonymous_id)
         anonymous_id, variant, created_at AS first_at, path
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
         CASE
           WHEN visitor.path = '/' THEN 'home'
           WHEN visitor.path LIKE '/models%' THEN 'models'
           WHEN visitor.path LIKE '/blog%' THEN 'blog'
           WHEN visitor.path LIKE '/developers%' THEN 'developers'
           WHEN visitor.path LIKE '/legal/%' THEN 'legal'
           WHEN visitor.path IN
             ('/login', '/register', '/forgot-password', '/reset-password')
             THEN 'auth'
           ELSE 'other'
         END AS entry,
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
  UNION ALL
  SELECT 'entry_' || entry, variant, is_converted
  FROM measured WHERE NOT had_account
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

Remove the losing pages, the flag, the experiment branch of `proxy.ts`,
`lib/experiments/` and the exposure in a separate change.
