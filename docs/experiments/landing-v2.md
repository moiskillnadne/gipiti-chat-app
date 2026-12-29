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
- The old page is served, and the flag not asked, for: search robots and link
  previewers (`server/experiments/is-crawler.ts`, by user agent), a request
  with no id that is not a page load, and `HEAD`.
- A flag that errors or takes more than 1000 ms also means the old page, logged
  once per server instance (the flags library adds its own line per failed
  read). That page is marked, see "Failed flag reads".
- A signed-in visitor goes from `/` to `/chat` as before.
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

## Failed flag reads

A visitor of the new half who gets the old page because the flag failed must
not count as "old", and would later be dropped for having seen both, which
happens to the new half only. So the proxy marks such an answer with the
script-readable cookie `gipiti_landing_fallback` (5 minutes, as long as the
client router keeps the page it fetched; cleared by the next answer that gets a
result). The exposure then has `isFallback: true`, sets no
`experiments.landing_v2` on later events, and **is left out of the analysis
entirely**: it is neither a first exposure nor a variant seen. Later exposures
of the same visitor are not marked and count as usual.

Count the failures (also during the test; a rising share is a breakage):

```sql
SELECT date_trunc('day', created_at) AS day,
       count(*) FILTER (WHERE (props->>'isFallback')::boolean) AS failed,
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

Once, before the start (the flag itself already exists):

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

## Speed, measured 2026-12-29

Production build on a developer machine, `/?landing=old` against `new`, 390 px,
4x slower CPU, 1.6 Mbit/s, 150 ms latency, cache off, five runs each, medians:

| | old | new |
|---|---|---|
| LCP | 1.37 s (the heading) | 2.11 s (the picture in the app window) |
| CLS | 0.000 | 0.000 |
| Transferred | 1200 kB | 539 kB |

The proxy: a warm flag read adds about 0.1 ms to `/`. The first read of a fresh
server took 255 to 452 ms, near the 500 ms cap, so a cold start in production
may answer some first visitors with a marked fallback: watch the share above.

## How the test is read

**Main metric.** The share of new visitors who create an account within 7 days
of their first exposure. A visitor is a `gipiti_aid`
(`AnalyticsEvent.anonymous_id`); the account is joined through
`User.signup_anonymous_id`.

Excluded: testers, `isForced` exposures, `isFallback` exposures (the exposure,
not the visitor), accounts with
`signup_bonus_withheld_reason`, visitors who already had an account, and
visitors who saw both variants (by any exposure that is not `isFallback`).

**Secondary.** First message, verified email, return after 1 and after 7 days,
bonus spent per active account. Payments are shown and do not decide.

**Guards.** Page errors, form errors, load speed.

**Length.** At least 28 days and at least 500 sign-ups from the home page.

**Sample ratio check.** If the split of exposed visitors differs from 50/50 with
p < 0.001, the result is not trusted until the cause is found. An exposure is
recorded only after the page's scripts run, so a slower page loses slow phones.

**Decision**, by the 95% interval of the difference (new minus old) of the main
metric:

- wholly above zero: the new page;
- wholly below zero: the old page;
- otherwise the new one if its lower bound is not worse than −10% relative;
- if that is not proven, two more weeks, then the owner decides.

**Early stop** only on a breakage or a halving of sign-ups.

## After the decision

Remove the losing page, the flag, the landing branch of `proxy.ts`,
`lib/experiments/` and the exposure in a separate change.
