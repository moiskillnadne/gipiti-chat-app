---
date: 2026-12-29
status: done
branch: claude/trusting-sammet-2b3c6d
---

# Webvisor does not record chats

## Goal

Yandex Metrika's Webvisor records nothing of what is in a chat: messages, composer, chat titles,
projects, file names, dialogs over the chat. Page views, goals, the click map and Webvisor on the
marketing pages stay as they are. No visual change.

## What was measured

The real `tag.js` was run in a local headless browser with every request to Yandex intercepted (none
left the machine) and its payloads searched for marker words.

| What | Masked by a wrapper with `ym-hide-content` | Masked by the class on `<body>` |
|---|---|---|
| text in the tree, text added or changed later (streaming) | yes | yes |
| portals (dialogs, menus, toasts) | no | yes |
| Next's inline data `<script>`s, which hold the whole chat, or a page's props such as memory facts on `/account/memory` | **no** | yes (only the chat screens have it) |
| an element or text removed within about 50 ms of being added | **no** | **no** |
| `title`, `alt`, `aria-label`, `placeholder`, `poster` | **no** | **no** |

- Metrika asks `matches(".ym-hide-content *")` at the moment it reads a node, up to 50 ms or more after it
  was added. A node that is already out of the page has no masked ancestor, so its text goes out raw.
- `trackLinks` sends the address and the text of a clicked link. `ym-disable-tracklink` counts only on
  the `<a>` itself, not on a container.
- The click map sends the tag path, the coordinates and the page address. No content: left on.
- `document.title` is static on the chat pages.

## Changes

1. `client/shared/analytics/webvisor-mask.ts`:
   - `installWebvisorGuard(document)`, once per page from `YandexMetrika` (root layout), before the tag
     is requested, so that on a client navigation into the chat it is not behind Metrika's own
     listener and observer. While `<body>` has the class it puts the class on removed nodes (a removed
     text node goes into a masked `span`) and adds `ym-disable-tracklink` to a clicked link;
   - `startWebvisorMask(document)`, while the chat layout is mounted: keeps `ym-hide-content` on
     `<body>` and takes it off one tick after leaving, when React has removed the chat.
2. `components/analytics/webvisor-mask.tsx`: starts it in a layout effect and prints an inline script that
   sets the class while the HTML is parsed, so a slow hydration leaves no gap.
3. `app/(chat)/layout.tsx`: mounts it; `ym-hide-content` also on the `SidebarProvider` wrapper.
4. Attributes with user data on the chat screens and the memory row: an `aria-label` becomes `sr-only`
   text, an `alt` becomes empty plus `sr-only` text where the name is not shown beside it, a `title`
   becomes a tooltip (`components/ui/name-tooltip.tsx`), markdown `title`/`alt` of a message is dropped
   from the attributes.
5. `ym-disable-keys` on the text fields of the chat screens.
6. `app/account`: chat titles in «Операции», project names in «Память».
7. Tests, `docs/analytics.md`, `components/analytics/CLAUDE.md`.
8. The server render puts `<link rel="preload" as="image">` with a chat picture's address into the
   page, and Metrika sends it raw: `startWebvisorMask` removes these links.
9. `lib/download.ts` no longer puts its temporary anchor into the page: `download` holds the file name,
   and Metrika restores the attributes a removed node had.
10. `components/yandex-metrika.tsx`: on every page the init script hides all inline scripts at `load`,
    before the `lazyOnload` tag reads the page.
11. Pictures of a chat have no `srcset` (Metrika's document `load` handler sends `currentSrc` of such a
    picture unmasked): the attachment thumbnail uses `getImageProps` without it.
12. The lightbox draws video slides itself (`components/elements/lightbox-video.tsx`): the address is on
    `<video>`, whose `src` is masked, not on `<source>`.

## Risks

- The class on `<body>` stays after leaving the chat and masks the marketing pages: covered by a test.
- A new attribute with user data: a source test lists the attributes of the chat screens.
- `tag.js` can change. The recording is checked by the owner after the release.

## Verification

`pnpm check`; e2e of the touched screens; the real `tag.js` against the real chat page with marker words in
messages, titles, file names and projects; screenshots before and after.
