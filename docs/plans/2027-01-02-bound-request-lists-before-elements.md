---
date: 2027-01-02
status: done
---

# Limit the length of two request lists

**Goal.** A chat message takes at most 500 parts; the journal keeps its limit of 20 events.

**Files.** `app/(chat)/api/chat/schema.ts`, `server/api/v1/journal/contract.ts`, their tests.

**Order.** Schema changes, tests, `pnpm api:spec`, `pnpm check`.

**Risks.** A real message with more than 500 parts would be refused; that is far above what the
composer is used for. The API spec and the client contract stay unchanged.

**Verification.** Unit tests, the characterization tests, `pnpm check`, CI.
