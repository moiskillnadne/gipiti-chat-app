# Experiments

The home page A/B test: `docs/experiments/landing-v2.md` (behaviour, preview,
split commands and the reading rules fixed before the start).

- `resolve-landing-variant.ts` holds every decision about `/`; it is pure and
  `proxy.ts` only carries it out. The flag is read by
  `server/experiments/evaluate-landing-flag.ts` (1000 ms cap, never throws).
- An old page the split did not choose (failed read, or flag not asked) is
  marked with its reason and left out of the test. So `isNewLandingEnabled` has no `defaultValue`; adding one would
  turn errors back into `old` without a trace.
- Both home pages must stay static: the variant is chosen by a rewrite in
  `proxy.ts`, and a page learns `isForced` from the `gipiti_landing_forced`
  cookie in the browser. Do not read cookies or flags in either page.
- Do not branch on flight headers in the proxy: Next strips `rsc` and
  `next-router-prefetch` from the request, and a full load and a client
  navigation must get the same page.
- `proxy.ts` makes the `gipiti_aid` of a first visit before routing, so that the
  flag sees the id the browser keeps.
- Each home page mounts `LandingExposure` with its own variant, and
  `LandingGuards`.
- The analysis SQL is in the experiment doc and an integration test runs it
  from there.
