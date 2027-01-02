# GIPITI design guide

How the product looks today, for whoever draws or builds the next screen. It documents the areas redesigned in
December 2026 and invents nothing. When sources disagree, the earlier one wins: the account (`app/account/`, with
`components/memory/`), the composer (`components/composer/`), projects (`components/projects/`), the question card
(`components/questions/`), the new home page (`components/landing-v2/`), then `app/globals.css` and `app/layout.tsx`.

Not a model: `app/(auth)/` and `components/auth-form.tsx` (default shadcn form with grey fields), and the old
marketing pages in `components/landing/` (gradients, `text-4xl` to `text-7xl`, large round cards). "D1" to "D8" point
to the owner's decisions in section 9: a new screen follows them even where the old ones do not yet.

## 1. Character

GIPITI is quiet paper with ink on it: a warm off-white page, white cards with a hairline border, near black text and
buttons. One yellow, "citrus", marks the thing to press or the thing chosen. Hierarchy comes from size and light
weight, not from colour or shadow: a big thin number, then plain rows. Screens are lists of rows that say their
current value, so a person sees the state without opening.

It never looks like: a dark theme, a gradient background, a purple "AI" glow, a dashboard of coloured tiles, a card
with a heavy shadow, a page with several yellow buttons.

## 2. Colour (`app/globals.css`)

**There is one theme, light.** The file says "light-only design tokens"; there is no dark palette and no `dark:` class
in the redesigned areas. Do not draw a dark variant. Contrast was computed from the token values.

| Token | Value | For |
| --- | --- | --- |
| `paper` | `#fafaf9` | page background; text on ink |
| `paper-2` | `#f1f0ec` | desktop account column, sidebar, bottom sheet, hover of a row, quiet buttons, code |
| `paper-3` | `#e8e7e2` | current row in the column, hover on `paper-2`, empty track, account skeletons |
| `card` | `#ffffff` | cards, row groups, composer, menus, outline buttons |
| `rule` | `#e3e2dd` | every hairline and card border |
| `rule-strong` | `#c9c8c2` | outline button in the account, sheet grip, switch that is off, radio ring |
| `ink` | `#14161a` | text, the main button, bars, switch that is on, focus outline |
| `ink-2` | `#3d4147` | body text under a title, icons of rows, hover of the ink button |
| `ink-3` | `#696d74` | secondary text: values, notes, dates, placeholders. 4.98:1 on paper, 4.2:1 on `paper-3` |
| `ink-4` | `#a8acb2` | decoration and disabled icons, never text |
| `citrus` | `oklch(0.82 0.16 95)` ≈ `#e5c226` | the accent fill, always with ink on it (10.4:1) |
| `citrus-soft` | `oklch(0.92 0.08 95)` ≈ `#f5e5a8` | chosen row (at 55%), search match, 50% spend notice, drop zone |
| `citrus-deep` | `oklch(0.62 0.16 60)` ≈ `#c96900` | drop-zone border, upload spinner, pinned mark. Not text (3.6:1) |
| `citrus-ink` | `oklch(0.52 0.16 60)` ≈ `#a84a00` | tick of a chosen row, last seconds of a recording |
| `success-soft` / `success-ink` | `oklch(0.94 0.05 155)` / `oklch(0.51 0.13 155)` | "connected", "verified", money coming in |
| `warn-soft` / `warn-ink` | `oklch(0.95 0.06 70)` / `oklch(0.52 0.16 60)` | low balance, something needed first |
| `danger-soft` / `danger-ink` | `oklch(0.94 0.05 25)` / `oklch(0.53 0.18 25)` | failed payment, error text, destructive rows |
| `danger` | `oklch(0.58 0.18 25)` | fill of a destructive button, border of a wrong field |
| `topup` | `oklch(0.58 0.14 220)` | the top-up pool in the balance bar, only there and in the top-up dialog |

Text and thin glyphs take the `-ink` tone, fills and dots the base tone. `info` and `model-*` are not used in the
redesigned app screens. `.swatch-1` to `.swatch-6` name a project, never a state.

**The accent.** What the code does:
- In the chat it fills one button, ↑ (`composer/primary-action.tsx`), or «Отправить» on the last question
  (`questions/question-card-footer.tsx`). Both send a message.
- In the account no button is citrus: money buttons are ink. On the new home page the call to action is citrus
  (`landing-v2/shared.module.css`, `.accent`).
- As a tint it marks what is chosen in sheets and menus, and as a small mark on ink it means "on" or "act": the tick
  of a checkbox, the memory switch, «Вернуть» in the undo toast.
- The fill of a bar shows how full a project is (`projects/home/capacity-bar.tsx`), and the sidebar draws the user's
  letter on citrus.
- So: one citrus **button** per screen at most, beside small marks. It is never a text colour on paper (1.7:1).

## 3. Type (`app/layout.tsx`)

- **Rubik** (300 to 700), the face of everything.
- **Fraunces** (300 to 500) through `--font-display`, for amounts of money: the balance, totals, the sum chips of the
  top-up. It has **no Cyrillic**, so a Russian title set in it is drawn in Rubik.
- **Geist Mono**, for keys, file types, timers, percents. The app loads its Latin subset only, so Cyrillic in it falls
  back to another face. That is one more reason not to use it for labels.

App weights: 300 for big titles and money, 400 for text, 500 for labels, buttons and small titles. 600 is rare (title
of a bottom sheet, title of an alert). 700 exists only on the public pages.

| Size (phone → desktop) | Weight | Where |
| --- | --- | --- |
| `clamp(44px,18.5vw,72px)` → 64 | 300 Fraunces, -0.035em | balance (`account/_components/money-figure.tsx`), kopecks 32 → 28 |
| 56 and 40 | 300 Fraunces | total of a section, a tile; kopecks 25 and 20 |
| 26 → 40 | 300, -0.02em | first-use screen of projects |
| 17 → 30 | 500 → 300, -0.02em | title of an account section (`section-header.tsx`) |
| 22 → 30 | 400 → 300, -0.02em | name of a project |
| 26 | 300, -0.02em | the sentence that states a status: «Продлится 14 января» |
| 20 | 500 | title of a desktop dialog, of a confirmation sheet |
| 18 | 500 | the question in a question card |
| 17 | 500 | phone screen title, title of a card's content |
| 16 | 400 | label of a row, text of a message, every field on a phone |
| 15 | 400 / 500 | value of a row, button, menu item / title of a notice, a card, a template |
| 14 | 400 | body of a notice, heading of a group, captions |
| 13 | 400 | description under a label, note under a group, error under a list |
| 12 to 12.5 | 400 | desktop menus and hints only |

Line height: 1.3 for a row's label, 1.4 for its description, 1.45 for notices and notes, 1.5 for paragraphs, 1 for
money. Headings from 22 px take -0.02em.

Numbers: `body` turns tabular figures on; amounts in rows also carry `tabular-nums`. In the big figure the whole part
leads and the kopecks and ₽ are smaller, in `ink-2`.

The home page has its own steps (`landing-v2/*.module.css`): h1 `clamp(35px,4.7vw,64px)` 700, h2
`clamp(30px,3.7vw,50px)` 600, text 17, lead 19 → 17 on a phone. See D7.

## 4. Space, radii, borders, shadows

- Page gutter 16 on a phone. Account column 24, section 40, projects 24 to 32 on a desktop.
- Between blocks 20 (`gap-5`), 24 to 28 on a desktop. Heading to its group 8. Inside a notice 12 to 16.
- A row: 16 at the sides, 14 between icon and text, 10 before the value. A card: 16.
- Radii are written as numbers more often than as tokens:

| Radius | Where |
| --- | --- |
| 26 phone, 20 desktop | composer, question card |
| 20 | bottom sheet (top corners), dialogs |
| 16 | cards, row groups, notices, confirmations in the account |
| 18 | side cards and dropdown menus of projects |
| 14 | composer popovers, project fields and buttons, attachments, undo toast |
| 12 | square 44 px header buttons, buttons of the account, link box |
| 10 | items of a dropdown, rows of the model list, current row of the column |
| 6 | rows of the «+» popover (`composer/menu-row.tsx`) |
| 999 | `Button`, composer buttons, model button, chips |

- Borders: 1 px `rule`. Rows are divided by a hairline that starts at the text, not at the icon; the last one has
  none.
- Shadows are for things that float: composer `shadow-md` (`shadow-lg` in focus), question card `shadow-lg`, composer
  popovers and dialogs `shadow-pop`, dropdowns `shadow-md`, the white pill of a segment `shadow-sm`. **Cards on the
  page have no shadow.**

## 5. Layout

- **Breakpoints.** `md` (768 px) swaps shells: sheet or popover, one-row or full composer, phone or desktop header.
  `lg` (1024 px) gives the account its second column. Projects show the side cards from 51rem of their own container
  (`@container`). The home page uses 760 and 1000 px. Small fixes go down to 359 px, so check 360 px.
- **Phone.** Header: a grid of 44, title, 44 with the title centred at 17 px; at the left a square 44 px back button
  (white, hairline, radius 12). Then one column of blocks. A list and its detail are two screens: `/account` shows the
  list, a section replaces it (`account-shell.tsx`). In projects the main action stands in a bottom bar
  (`projects/list/page-chrome.tsx`), in a project the composer does.
- **Desktop account.** Left, a 360 px `paper-2` column that never leaves: «В чат», balance, «Пополнить», sections as
  flat rows with the current one on `paper-3`. Right, the section, at most 720 px wide on `paper`, title 30 px at the
  left.
- **Other desktops.** Sidebar 16rem. Chat text and composer up to 56rem. A project up to 1180 px with a side column of
  20 to 26rem. The home page 1184 px.
- **Sheet against popover.** The same content gets two shells: a bottom sheet below 768 px, a popover beside its
  button (menus) or a centred dialog (forms) above it. A sheet is `paper-2` with white cards inside, a grip, a round
  44 px close button at the left and a centred title; it is dragged down to close and is at most `100dvh - 84px` tall.
  Deeper levels slide inside it, with a back arrow in place of the ×. Popovers grow out of their button.
- **Touch.** Targets are at least 44 px on phones and on touch screens of any width (`(pointer:coarse)`,
  `(hover:none)`); a smaller drawing sits inside a larger button (the 24 px × of an attachment, the switch). Desktop
  may go to 36 to 40. Rows are 56 px, list rows with two lines 60 to 68. Nothing depends on hover alone.
- **Safe areas.** The viewport is `viewport-fit=cover`. Whatever touches the bottom pads with `max(<own padding>,
  env(safe-area-inset-bottom))`; a sheet uses `--sheet-bottom-space` (22 px at least).
- **Keyboard.** Fields are at least 16 px on phones, or iOS zooms (`globals.css`). A sheet takes the focus itself on
  touch, so the keyboard does not cover it on opening. Heights are in `dvh`. No code reads `visualViewport`: a pinned
  field over the keyboard has to be tried on a real phone.

## 6. Components to reuse

| Need | Take | Notes |
| --- | --- | --- |
| Button | `components/ui/button.tsx` | pill, 40, `lg` 44; press scales to 0.98 |
| Wide button of the account | classes in `account/_components/balance-section.tsx` | 48 px, radius 12, ink or outline. See D1 |
| Button or link inside an account section | `buildActionClass`, `ActionLink` in `account/_components/access-links.tsx` | 44 px, radius 12 |
| Round button | `composer/round-button.tsx` | soft, ink, citrus |
| Row of settings | `account/_components/settings-row.tsx` in `settings-group.tsx`, `named-group.tsx` | icon 20, label, description, value, chevron only if it leads somewhere |
| Amount, row of money | `account/_components/money-figure.tsx`, `pool-bar.tsx`; `spending/_components/money-row.tsx` | credit in `success-ink` |
| Section title and way back | `account/_components/section-header.tsx` | |
| Bottom sheet | `components/ui/bottom-sheet/` (`SheetHeader`, `SheetCard`, `SheetRow`) | |
| Form in a sheet or a dialog | `projects/sheets/responsive-dialog.tsx` | the footer stays, the content scrolls |
| Confirmation | `account/_components/confirm-dialog.tsx` | stays open while it works and if it fails |
| Popover, dropdown | `composer/popover-class-name.ts`, `menu-row.tsx`; `ui/dropdown-menu.tsx` as in `projects/list/row-actions.tsx` | dropdown items are 44 px |
| Switch | `ui/switch-track.tsx`; `memory/memory-switch-row.tsx` | the whole row or a 44 px button is the switch. See D5 |
| Tick with an explanation | new kind, for a consent | the whole frame is the `<label>` of a checkbox, at least 44 high, `rule`, radius 16, 14 × 16 inside; box 24, radius 7: empty with a 1.5 `ink-3` border, chosen `ink` with a `citrus` tick; label 16, explanation 13 `ink-3`; never chosen by default |
| Segments, answers to choose | `ui/sliding-segments.tsx`, `spending/_components/source-filter.tsx`; `questions/question-option.tsx` | |
| Notice | `account/_components/home-notice.tsx`, `past-due-block.tsx` | warn, neutral; danger with a button |
| Toast | `components/toast.tsx`; `memory/undo-toast.tsx` for «Вернуть» | the first at the top, the second at the bottom |
| Project mark, skeleton | `projects/project-tile.tsx`; `ui/skeleton.tsx` | |

Icons: `lucide-react`, 20 px in rows, 16 to 18 in buttons; stroke 2 in the account, 1.6 to 1.8 in the composer and
projects.

**States**
- *Loading.* Skeletons of the real blocks at their real height, the title already there
  (`account/memory/loading.tsx`). Old data under a new request fades to 50% (`spending-section.tsx`). A working button
  keeps its place and changes its words: «Сохраняем…». Spinners only for files and for a payment being confirmed.
- *Empty.* A short sentence and what will bring something here, inside the card that would hold the list («Пока
  пусто»). With an action if there is one: `api-keys/_components/keys-empty.tsx`. A whole first-use screen exists only
  in projects (`projects/list/empty-state.tsx`).
- *Error of a part.* A white card with what failed, why, and «Повторить» in its place
  (`spending/_components/load-error.tsx`); the rest of the screen keeps working.
- *Error of an action.* `danger-ink` text by the button or the field, `role="alert"`, the form stays.
- *No money or access.* A `warn-soft` notice or a card that names the condition and gives the one step
  (`api-keys/_components/create-note.tsx`, `keys-gate.tsx`). The blocked button stays, disabled.

The account aims at one filled main button per desktop screen, «Пополнить», and outlines the rest
(`api-keys/_components/create-button.tsx`). Integrations break it: every «Подключить» is filled.

## 7. Motion

| What | How |
| --- | --- |
| Colours, hover, press | 150 to 160 ms, `ease-canon` = `cubic-bezier(0.22, 1, 0.36, 1)`; press scales to 0.96 to 0.98 |
| Popover | in 250 ms from 0.96, out 150 ms, `ease-out` |
| Bottom sheet | in 400 ms `ease-canon`, out 250 ms ease-in; released, settles with a 300 ms spring |
| Level inside a sheet | in 250 ms from 24 px, out 150 ms by 12 px |
| Composer grows, shrinks | spring 300 ms, 250 ms, no bounce |
| Icons and labels that swap | 300 ms spring; 200 ms in, 150 ms out |
| Question card | 240 ms, fade and 8 px up |
| Dialog | 240 ms, zoom from 0.95 |

Leaving is faster than coming. Nothing bounces. The account itself hardly moves: rows change colour, pages do not
slide, numbers do not count up. The composer does not animate on its first render.

Reduced motion: `globals.css` cuts CSS motion to a short fade, `components/reduced-motion-config.tsx` does it for
framer-motion. An imperative `animate()` and `filter` are not covered: ask `useReducedMotion()`.

### Thoughts and steps of an answer (`components/answer-steps/`, flag `isAnswerStepsEnabled`)

- **Line.** One per answer, where the first step came (above the answer as a rule, under a text written before it): 24 px high, 14 px `ink-3`, no frame, 8 px to the icon and to the answer. While the
  model works a light runs over the words (2.2 s a pass, `animate-steps-light`); a text stays at least 900 ms, swaps as
  other labels do, and «Всё ещё думаю…» comes after 12 s without news. No seconds. After the answer: the outcome, up to
  three site icons and a chevron. Refusals and a failed search are `warn-ink` with an icon. It is the only thing that
  moves: the model's icon does not glow. With nothing to open it is plain text.
- **Window «Ход ответа».** A bottom sheet below 768 px; above, a popover under the line, 240 to 440 px wide and at most
  500 px high, which opens upward when there is too little room below and stops at the composer. It follows the current
  step until scrolled up, never closes by itself, and closing gives the focus back to the line without scrolling.
- **Chain.** A dot for a thought, the tool's icon for an action, a thread from the first mark to the last. A long thought
  is six lines and «Показать всю мысль». Sites are chips under the query that found them first. A failed step is
  `danger-ink`, a refused one `warn-ink`.
- **Past chats.** The line says «Искал в прошлых чатах» (in a project «…в чатах проекта»), the window lists the found
  chats as links, each once. Under a finished answer `answer-chat-list.tsx` lists the chats that were read: a card of
  rows with title and date, three shown and the rest behind «Ещё N чата», a deleted one without a link. It slides in
  (240 ms, 8 px) only under an answer seen being written.

## 8. Texts (`messages/ru.json`)

Russian only, polite «вы» in lower case, short, plain. Say what happened, then what to do. No exclamation marks and no
«пожалуйста»: none of the 743 texts of the account, memory, keys, integrations, projects and question card has one.
«Ёлочки» for names, «…» as one character. A button is a verb («Пополнить»), or the verb with its object where the page
has several. A value in the list of sections starts in lower case («продлится 14 января»).

- «В этот день в {time} спишется {amount}, и столько же придёт на баланс.» `account.subscription.active.charge`
- «Вернуть {facts} будет нельзя. Память проектов останется.» `memory.clearAccountText`: what goes and what stays
- «Пока никого. Когда друг создаст аккаунт по вашей ссылке, он появится здесь.» `account.invite.empty`
- «Не удалось скопировать. Выделите ссылку и скопируйте вручную.» `account.invite.link.copyFailed`
- «Если деньги списались, баланс обновится в течение нескольких минут. Перед повторной оплатой проверьте баланс и
  историю операций.» `auth.subscription.balance.topup.unconfirmed.advice`
- **Errors** start with «Не удалось …» or with the fact («Сессия закончилась.») and end with a step. No code, no
  blame, no apology. When the outcome of a payment is unknown the text says so and offers no second payment. The retry
  button is «Повторить». Shared texts: `messages/ru.errors.json`.
- **Plurals**: `{count, plural, one {# факт} few {# факта} many {# фактов} other {# фактов}}`.
- **Money**: `formatCurrency` (`lib/billing/money.ts`) gives «1 999 ₽» and drops zero kopecks, also the last one
  («1 248,5 ₽»); `formatExactMoney` (`account/_lib/`) always shows both digits, «1 248,50 ₽»; a minus is «−»; an
  unknown amount is «—».
- **Dates** are Moscow dates, «14 января», with the year only when needed (`lib/utils/format-billing.ts`). Leave room:
  a label may take two lines, and a value in `SettingsRow` wraps instead of being cut.

Older texts still say «Пожалуйста, дождитесь завершения ответа модели!», «Вы абсолютно уверены?» or «Отправить
сообщение...». Do not copy them; fix them when you touch the screen.

## 9. Differences between the areas

Follow the first column.

| Follow | Found |
| --- | --- |
| Group heading: 14 px, sentence case, `ink-3` (account) | projects: 11 px mono capitals; top-up and key dialogs: 10 px mono capitals |
| Card radius 16 (account) | projects: 14 for tiles, 18 for side cards |
| `ChevronLeft` for back (account, sheets) | projects: `ArrowLeft` |
| Load error as a card at the left, filled button (account) | projects: centred text, outline button |
| Account skeletons on `paper-3` | default `paper-2` is almost invisible on paper (1.09:1); spending uses it |
| Backdrop of ink at 30 to 35% (`Dialog`, `BottomSheet`) | `AlertDialog` and `Sheet`: black at 80% |
| Chosen row in a menu: `citrus-soft` and a tick; chosen answer in a form: ink mark | the sort menu has a plain tick, top-up chips an ink border |
| `components/toast.tsx` | many places call `sonner` directly, which looks different |
| 44 px targets | 28 px × in the top-up and key dialogs, 26 px × in the spend notice, 40 px in the question card |
| `ink-3` on `paper`, `paper-2`, white | the value of the current row in the account column stands on `paper-3`: 4.2:1 |

**Decided by the owner on 2026-12-29.** These are rules for every new or redrawn screen. Existing screens were not
changed by the decision: bring one in line when you redraw it, not in passing.

- **D1. Corners of large buttons:** 12 px for wide buttons and buttons of a page, a pill only in the chat. Found today:
  12, 14 and a pill, all three inside the account.
- **D2. The money dialogs** (top-up, cancellation, API keys; `account/_components/top-up.module.css`) keep the older
  look and are not a model. They are to be rebuilt on `ResponsiveDialog`, the top-up first.
- **D3. The last button before something is lost** is red wherever it cannot be undone, in one tone, `danger-ink`. Ink
  is for what can be undone. Found today: ink for deleting a project or a file.
- **D4. A confirmation on a phone** is a bottom sheet, with the buttons under the thumb; on a desktop a centred
  dialog. Found today: `ConfirmDialog` is a centred window on a phone too.
- **D5. A switch that is on** has the citrus thumb, as in `memory/memory-switch-row.tsx`. Found today: a white thumb in the
  composer.
- **D6. The second part of the balance** is called «Пополнения и бонусы» everywhere. Found today: «Дополнительно» in
  the top-up, the cancellation and the quiz.
- **D7. Weight of titles:** thin in the app, bold on public pages. A new public page follows the new home page.
- **D8. Words:** the app speaks as «мы» («Проверяем…», «Сохраняем…»), and it is «почта», not «email». One exception
  (decided 2026-12-30): the model speaks of its own steps as «я» («Ищу», «Уточняю», «Искал»), in the line and the window
  of thoughts and steps. Found today:
  «Проверяю…» in integrations and the chat.

## 10. Письма (`server/modules/email/layout/`)

HTML letters, one layout for a phone and a computer. Tables `role="presentation"`, inline styles only: no `<style>`,
media queries, web fonts, SVG, forms or scripts. Width up to 600, padding 24 top, 16 sides, 28 bottom; light colour
scheme. The system font stack, not Rubik. The preheader is the first thing in `<body>`, hidden and padded so that the
letter's text (or a code) does not show in the list of letters. Every letter has a text version with the same words and
full links. Every value is escaped.

Colours: paper `#fafaf9` (page, text on the button), card `#ffffff`, ink `#14161a`, introduction `#3d4147`, small text
`#696d74`, line `#e3e2dd`, quiet `#f1f0ec` (tip number, request of a model card). No yellow.

| Block | Look |
| --- | --- |
| Header | logo on a white circle 44, 10 px, «GIPITI» 18/24 500 |
| Heading, introduction | 30/36 300; 16/24 `#3d4147` |
| Group title, note | 14/20 and 13/19 `#696d74` |
| Card, row | radius 16, 1 px line; row 16/21 with 13/18 under it, «›» when it leads somewhere |
| Button | one per letter, full width, ink, radius 12, 48 high |
| Sum, code | 56/60 300 with kopecks 28; 42/50 300, split in threes by a no-break space |
| Footer | 13/20 `#696d74`: why the letter came, unsubscribe where it applies, the legal line |

Anything tapped is at least 44 high. Pictures are JPEG or PNG at full addresses; a changed one gets a new name.
