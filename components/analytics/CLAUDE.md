# Analytics components

Read `core/analytics/CLAUDE.md` before changing anything here.

- `AnalyticsPageViews` also sends `page_engaged` when the page is hidden or left (another path, or `pagehide`), cumulative per `viewId`, through `trackOnPath` because the address may have changed by then. `pageshow` with `persisted` starts a new view and a new `page_viewed`.
- `AnalyticsPageViews` also reads the result cookie of a sign-in through a service once per page load (`client/shared/analytics/track-sign-in-result.ts`): the server redirects, so the browser cannot know the outcome by itself. A success reached by the code page is reported by the full load that follows it; a refusal on that page reports itself (`app/(auth)/_components/external/leave-to-login.ts`).
- `SectionViews` reports the `[data-section]` elements of its page as `section_viewed`; mount it after the sections and give each a snake_case id.

## Webvisor and the chat screens

Webvisor records nothing of a chat (`docs/analytics.md`, "Yandex Metrika"). On a new chat screen:

- The text of the user (chat titles, project and file names, prompts, model text) never goes into
  `title`, `alt`, `aria-label`, `placeholder`, `download` or `data-*`: Metrika sends those as they
  are. Use `sr-only` text, `aria-labelledby`, or `components/ui/name-tooltip.tsx` instead of
  `title`.
- A picture or video has its address on `<img>` or `<video>` itself, never on `<source>` or in
  `srcSet`; a `next/image` `Image` is `unoptimized` (or `getImageProps` without `srcSet`).
- A text field has `ym-disable-keys` in its `className`.
- A layout outside `(chat)` that shows chats mounts `WebvisorMask`.

`__tests__/chat-screen-attributes.test.ts` reads the JSX of `app/(chat)`, `app/account/memory`,
`app/account/spending` and `components/` (without the marketing folders). It fails on:

- `alt`, `aria-label`, `aria-description`, `aria-roledescription`, `aria-valuetext`, `placeholder`,
  `poster`, `srcSet`, `data-*`, `<source src>`, `download` on an element, and `title` on an element
  or a component named `*Action`, `*Button`, `*Image`, `*Item`, `*Link` or `*Trigger`, when the value
  is an expression other than a translation without parameters;
- `next/image` without `unoptimized`;
- a text field without `ym-disable-keys`.

An exception goes into its `ALLOWED` list with a reason. It does not see a spread (`{...props}`), an
attribute set from code, or markup a library draws.
