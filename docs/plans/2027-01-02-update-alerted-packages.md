---
date: 2027-01-02
status: done
---

# Update the packages with open dependency alerts

**Goal.** Bring every package with an open alert to a fixed version, as new as its parent allows,
and show that the app behaves as before. The PR is not merged without the owner's yes (`zod`
reaches sign-in, payments and webhooks).

**Packages.**

| Package | How |
| --- | --- |
| `zod` 3 → 4 | direct; migrate the v3 imports, keep what is accepted and refused |
| `parse5`, `semver`, `uuid`, `js-yaml` | lockfile, inside the parents' ranges |
| `drizzle-kit`, `@vercel/otel`, `@vercel/toolbar` | newer parent |
| `esbuild`, `image-size`, `postcss-selector-parser`, `@tinyhttp/send` | scoped override |
| `katex` | override; its class names changed, so `app/globals.css` changes with it |
| `domutils`, `css-what` | left: no `svgo` release uses a fixed version |

**Behaviour to keep.** v3 `.uuid()` takes any 8-4-4-4-12 hex, so it becomes `z.guid()`; `.errors`
becomes `.issues`; the tool schemas sent to models are compared before and after.

**Order.** Baselines (tool schemas, schema verdicts, CSS), dependencies, code, `pnpm check`,
integration tests, Playwright, browser check on the local database, review, PR.

**Risks.** Sign-in or payment input refused that was taken before; a tool schema a provider rejects;
formulas drawn differently; traces no longer exported.

**Verification.** The above, plus the API v1 snapshot and the `api-breaking` job.
