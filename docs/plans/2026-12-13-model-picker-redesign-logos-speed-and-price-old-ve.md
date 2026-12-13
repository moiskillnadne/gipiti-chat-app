---
date: 2026-12-13
status: done
branch: feat/model-picker-redesign
session: a3ab4220-a18a-4b48-a0d2-f75f658cb6e4
---

# Model picker redesign: logos, speed and price, old versions on their own screen

## Context

The chat's model picker (`components/ui/model-selector/`) lists 100+ models with provider colour dots, long descriptions, a "group by" switch and capability chips. The owner chose a new design (variant 2 in the canvas https://claude.ai/artifact/GjrB32xYLEjqsJEMHoR6aJ, after six rounds):

- provider logos instead of dots;
- speed as 0–3 bolts and price as 0–3 coins, no descriptions;
- tabs «Текст / Картинки / Видео»;
- column headers «Скорость» and «Цена» sort the list (carets show the direction; a caption at the left says the order, × resets it);
- old versions (a model whose line has a newer one: Opus 5 and Opus 4.8 once Opus 5.5 exists) leave the main list. A pinned row «Старые версии · N моделей ›» opens a second screen where each old model says in grey which version replaced it («есть Opus 5.5»). When the selected model is old, the row says «выбрана Opus 5»;
- desktop: a popover; phone: a bottom sheet with search at the bottom;
- search covers every model, current ones first, old ones under a «Старые версии» heading.

The owner asked for smooth animations and for the work to be done by a multi-agent team. Text tab after the change: 32 models in the main list, 29 old (61 today).

Visual source of truth (exact sizes, colours, copy): the canvas boards, also on disk as `/private/tmp/claude-501/s/140357001633/scratchpad/canvas/project/{Main,A-Mobile,A-Mobile-Search,A-Desktop-Old,A-Mobile-Old}.dc.html`.

## Decisions taken in this plan

1. **Speed and price are a static snapshot in code**, taken from the AI Gateway on 2026-12-13 (p50 throughput and first-token latency over an hour, first-tier prices). Data: `/private/tmp/claude-501/s/140357001633/scratchpad/model-picker-data.json` (already checked against `origin/main`: every visible text model has numbers, every successor exists and is current).
   - Answer time `t = firstTokenMs / 1000 + 800 / tokensPerSecond`; bolts: `t ≤ 3` → 3, `≤ 5` → 2, `≤ 8` → 1, else 0.
   - Typical answer cost `usd = (2000 · input + 800 · output) / 1e6`; coins: `< 0.00125` → 0, `< 0.0075` → 1, `< 0.01875` → 2, else 3 (the mockup's ₽ thresholds divided by 160).
   - Tooltips: speed «Ответ примерно за 3 с» (plus «, оценка» for estimated speed); price in words by level (no ruble figure: the client has no FX rate).
2. **Image and video tabs get no bolts, coins or sort headers**: we have no speed data for them. Their old versions are hidden the same way.
3. **"Old" is data, not a guess**: a map `old model id → current model id`, 47 entries (29 text, 13 image, 5 video), in the data file. A new model needs a performance entry (text) and the model it replaces gets a successor entry; unit tests enforce both.
4. Old chats bound to an old model keep working: nothing on the server changes, only what the picker shows.

## Files

New, pure logic in `lib/` (CLAUDE.md: business logic not in components):
- `lib/ai/model-lineage.ts`: `MODEL_SUCCESSORS`, `getSuccessorId(id)`, `isOldModelVersion(id)`.
- `lib/ai/model-performance.ts`: `TEXT_MODEL_PERFORMANCE` (the snapshot, with its date `PERFORMANCE_SNAPSHOT_DATE` and a comment on where the numbers come from), `TEXT_MODEL_POPULARITY`, `getModelPerformance`, `getAnswerSeconds`, `getTypicalAnswerUsd`, `getSpeedLevel`, `getPriceLevel`.
- `lib/model-picker/picker-rows.ts`: `getModelKind` (text / image / video, via `isImageGenerationModel` / `isVideoGenerationModel` in `lib/ai/models.ts`), `buildPickerRows(models)`, `sortRows(rows, sort)`, `nextSortForHeader(column, sort)`, `getActiveCaret(column, sort)`, `buildMainList`, `buildOldList`, `searchModels` (current first, then old; text, image, video in tab order), `describeOldVersionsEntry` (count or the selected old model).
- Tests in `__tests__/` next to each.

UI, `components/ui/model-selector/`, each file under 200 lines:
- rewritten: `index.tsx` (Popover on desktop, the picker's own bottom sheet on phones via `hooks/use-mobile.ts`, closed when the breakpoint is crossed while open; Cmd+K (also by `event.code`) and desktop search focus stay), `use-model-selector.ts` → state only (tab, sort, view, query), `model-list.tsx`, `model-row.tsx`, `trigger.tsx` (logo + name + chevron; keeps `span.truncate` for the e2e), `search-input.tsx`.
- new: `picker-panel.tsx` (main ↔ old versions screens, the search status, the phone chrome), `picker-views.tsx` (the main, old and search views), `picker-sheet.tsx` (phone bottom sheet: Radix Dialog + framer-motion, drag down from its top area to close; `components/ui/sheet.tsx` has no drag and no animation hooks), `use-picker-lists.ts` (the lists a view shows), `type-tabs.tsx`, `sort-header.tsx`, `model-meters.tsx` (bolts, coins), `provider-logo-tile.tsx` (reuses `providerLogos` from `components/icons/logos.tsx`), `old-versions-entry.tsx`, `old-versions-header.tsx`, `close-button.tsx`, `phone-bottom-block.tsx` (the phone's divider, «Старые версии» row and search, outside the scrolling list), `sheet-drag-context.ts` (lets the headers start the sheet's drag); the phone list ends with a legend for the bolts and coins (text tab); `lib/model-picker/format-row.ts` (answer seconds, match highlighting) with its test.
- deleted: `filter-bar.tsx`, `footer.tsx`, `speed-gauge.tsx`, `lib/ai/model-speed.ts` (only the picker used it) and `components/ui/model-dot.tsx` (no importer left).
- unchanged: `locked-hint.tsx` (shown under every view), `centered-scroll-top.ts`, the `onSelectModel` contract, `data-testid`s `model-selector-trigger`, `model-option-<id>`, `model-locked-hint`.
- `messages/ru.json`: new keys under `modelList.picker.*`; keys nothing uses any more are removed.
- `tests/e2e/chat-model.test.ts`: the second and third models are current ones; `pickModel` switches to the model's tab; a new case picks an old model through «Старые версии».
- `CLAUDE.md` (Client state / AI integration): one paragraph on the lineage map and the performance snapshot, and that adding a model means adding to both.

## Animations (values from the better-motion skill, framer-motion 11 already in the app)

- Global `MotionConfig reducedMotion="user"` (`components/reduced-motion-config.tsx`) already turns movement into fades for motion components; CSS enter/exit classes get a `motion-reduce:` opacity-only fallback. No `transition-all` in new code; name the properties.
- Desktop popover: from the trigger (`--radix-popover-content-transform-origin`), scale `0.96` → 1 and opacity, 250 ms ease-out on open, 150 ms on close.
- Phone sheet: slides up its full height, 400 ms `cubic-bezier(0.22, 1, 0.36, 1)` (the app's `ease-canon`), 250 ms down; backdrop fades 250 / 150 ms. Dragged down from its handle and title row, it closes past 25% of its height or above 500 px/s, else springs back `{ duration: 0.3, bounce: 0 }`.
- Tabs: the white pill travels between tabs with a `layoutId` unique to the picker, spring `{ duration: 0.4, bounce: 0 }`; the list under it swaps instantly.
- Sorting: rows move to their new places, `layout="position"`, spring `{ duration: 0.3, bounce: 0 }`, `layoutScroll` on the scroll box; off while a search query is typed and on tab switches.
- Main ↔ «Старые версии»: push, `AnimatePresence initial={false} mode="popLayout"` with the direction; the screen coming in moves 24 px and fades in over 250 ms ease-out, the one leaving moves 12 px the other way and fades out in 150 ms. The panel keeps a fixed height, so nothing jumps. Focus goes to «назад» on the way in and back to the row on the way out.
- Old-versions row label («27 моделей» ↔ «выбрана Opus 5»): 4 px rise and fade, 200 ms in, 150 ms out.
- Selected row tint, check mark, caret colours: 150 ms ease-out colour and opacity transitions. Row hover: background only, under `(hover: hover)`.

## Order of work (multi-agent)

Roles per the repo's `.claude/agents/`: `coder` (Sonnet) writes code, `review` (Opus) critiques, the main session orchestrates, runs checks and the browser, and reviews last.

1. Main: branch `feat/model-picker-redesign` from `origin/main` (PR #413 of the current branch is merged).
2. `coder` #1: the three `lib/` modules and their unit tests from the data file.
3. In parallel: `review` reads step 2's diff; `coder` #2 builds the UI (disjoint files) against step 2's exports, plus `ru.json` and the deletions.
4. `coder` #1 applies the lib review findings (SendMessage to the same agent).
5. `coder` #2 updates the e2e and `CLAUDE.md`.
6. `review` reads the whole branch diff; findings go back to `coder` #2 until clean.
7. Main: `pnpm check`, Playwright, browser check, own read of the diff, commit, PR against `main`.

## Risks

- e2e picks the first non-default text models, today `grok-4.6`, which becomes hidden: fixed in step 5.
- Layout animation of ~33 rows inside a scroll box: `layout="position"` + `layoutScroll`; check at 1/10 speed and on a phone viewport.
- Popover ↔ sheet switch at 768 px: `useIsMobile` is `false` on the first render; the picker opens only on a click, after the hook has settled.
- The snapshot drifts as prices change: the levels are coarse; a refresh is editing one file.

## Verification

- `pnpm check` (typecheck, Biome, unit tests, build).
- `pnpm exec playwright test tests/e2e/chat-model.test.ts --workers=2` locally (`gipiti-db-local` container), and the `chat-errors` case that opens the picker.
- Browser pane, `pnpm dev` signed in as the local tester, desktop 1280 px and phone 390 px: open the picker; switch tabs; sort by speed and price both ways and reset (watch rows move); open «Старые версии», pick Opus 5, reopen: trigger and row say Opus 5; search «son» shows Sonnet 5.5 and Sonar, then old Sonnet 5 and 4.6 (the match is anywhere in the name, as before); locked chat shows the hint; reduced motion emulated: no movement, only fades. Screenshots for the owner.
- `review` agent on the final diff.
