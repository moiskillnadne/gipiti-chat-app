---
date: 2027-01-02
status: done
---

# Limit the length of the project context and quiz lists

**Goal.** Project context keeps its limit of 20 entries; each quiz list takes at most as many
values as it has options. The length is checked before the elements.

**Files.** `lib/validation/bounded-list.ts` (new), `app/(chat)/api/projects/route.ts`,
`server/api/v1/_schemas/project.ts`, `server/modules/quiz/registry.ts`, their tests.

**Order.** Schema changes, tests, `pnpm api:spec`, `pnpm check`.

**Risks.** None for the screens: the quiz cannot send a value twice, and the context limit does not
change. The API spec and the client contract stay unchanged.

**Verification.** Unit tests, the characterization tests, `pnpm check`, CI.
