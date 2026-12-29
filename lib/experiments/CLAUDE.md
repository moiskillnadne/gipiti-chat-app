# Experiments

The public site A/B test (`site_v2`): `docs/experiments/landing-v2.md`
(behaviour, preview, split commands and the reading rules fixed before the
start). Plan: `docs/plans/2026-12-29-novyy-publichnyy-sayt-tselikom.md`.

- `site-pages.ts` is the one list of the test's pages and the mapping to the
  internal `/site-v2` addresses. `ready-site-pages.ts` lists those with a new
  version: only they are switched and only they report an exposure.
- `resolve-site-variant.ts` holds every decision; it is pure and `proxy.ts` only
  carries it out. The flag is read by
  `server/experiments/evaluate-landing-flag.ts` (1000 ms cap, never throws),
  at most once per request.
- An old page the split did not choose (failed read, or flag not asked) is
  marked with its reason and left out of the test. So `isNewLandingEnabled` has
  no `defaultValue`; adding one would turn errors back into `old` without a
  trace.
- A posted form is answered by the version of the page it was submitted from:
  `FormVersion` writes `gipiti_form_version` on `submit`. The answer of an
  action that sets cookies re-renders the route: the other version would replace
  the form and lose the success it was waiting for. So a server action must be
  run by a form's submit.
- A failed read repeats the flag's last real answer (`gipiti_site_split`); only
  a real answer writes it.
- The experiment's flag has its own client (`landing-flag-adapter.ts`), so that
  a slow cold start answers from the bundled definitions within our cap.
- No page of either version may read the variant or its cookies on the server:
  the variant is chosen by a rewrite in `proxy.ts`, and a page learns `isForced`
  from the `gipiti_landing_forced` cookie in the browser.
- Do not branch on flight headers in the proxy: Next strips `rsc`,
  `next-router-prefetch` and `next-router-state-tree` from the request, and a
  full load and a client navigation must get the same page.
- `proxy.ts` makes the `gipiti_aid` of a first visit before routing, so that the
  flag sees the id the browser keeps.
- `SiteExperiment` (`components/experiments/`) records the exposure, the
  guards, the section views (mark blocks with `data-section`) and the form's
  version. The layouts of the old pages (`(marketing)`, `(auth)`, `(legal)`) and
  of the new ones (`app/(site-v2)/site-v2/layout.tsx`) mount it; a page never
  does.
- `faq_opened` needs a `trackingPage` (`FaqSection`) or `TrackedDetails`, with
  the id of `analytics-page-id.ts`; a question's id is never its text.
- After a failed read the flag is not asked for 10 s on that instance.
- The analysis SQL is in the experiment doc and an integration test runs it
  from there.

## Adding the new version of a page

1. `app/(site-v2)/site-v2<public path>/page.tsx` (with its `layout.tsx`,
   `generateStaticParams` and `revalidate` as the old page has them). Components
   in `components/site-v2/<section>/`, the shell from `components/site-v2/`
   (`SitePage`, `Breadcrumbs`, `PageHeading`, `SectionHeading`, `CtaBand`,
   `FinalCall`, `FaqSection` / `FaqList`, `ChipRow` / `ChipLink`,
   `shared.module.css`). Metadata, texts and JSON-LD come from the modules the
   old page uses.
2. Add the page to `ready-site-pages.ts`, under its section's comment.
3. Add its line to `PARITY_PAGES` in `tests/e2e/site-v2-parity.test.ts`, and
   the address to `tests/e2e/site-v2-events.test.ts`.
