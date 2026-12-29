# Analytics components

Read `core/analytics/CLAUDE.md` before changing anything here.

## Webvisor and the chat screens

Webvisor records nothing of a chat (`docs/analytics.md`, "Yandex Metrika"). On a new chat screen:

- The text of the user (chat titles, project and file names, prompts, model text) never goes into
  `title`, `alt`, `aria-label`, `placeholder` or `data-*`: Metrika sends those as they are. Use
  `sr-only` text, `aria-labelledby`, or `components/ui/name-tooltip.tsx` instead of `title`.
- A text field has `ym-disable-keys` in its `className`.
- A layout outside `(chat)` that shows chats mounts `WebvisorMask`.

`__tests__/chat-screen-attributes.test.ts` checks the first two in the source. It does not see a
spread (`{...props}`) or an attribute set from code.
