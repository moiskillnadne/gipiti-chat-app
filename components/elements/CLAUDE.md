# Message rendering

- Message text is drawn by `response.tsx` (Streamdown). Its HTML is cleaned with the allow-list in `message-html-schema.ts` before KaTeX runs (`message-markup-plugins.ts`: a remark step renames the math classes, so Streamdown's own KaTeX skips them and ours runs after the cleaning). A new tag or attribute is allowed in the schema; callers cannot pass rehype or remark plugins. The blog has its own server renderer (`components/blog/CLAUDE.md`), which uses the same schema with `<video>` added and the same footnote step (`rehypeUnprefixIds`).
- Chat components draw messages with `lazy-response.tsx`, so an empty chat does not download the renderer (`contexts/CLAUDE.md`). Its plain-text stand-in cuts reasoning too and stays React text, never HTML.
- Plugin lists, the schema and the mermaid config are module constants: a streaming answer renders many times a second.
- Reasoning written as `<think>` is cut from the text by `hide-reasoning.ts`, because Streamdown splits the text into blocks before any plugin runs.
- A picture drawn by `generateImage` is not drawn again when the text of the same message holds its address as a markdown image: `lib/messages/hide-repeated-images.ts` cuts it in `components/message.tsx`, on screen only (stored text, copy and model history keep it).
- Mermaid is drawn in a sandboxed frame. `diagram-frames.ts` sizes the frame from the `viewBox` in its `data:` address; if a mermaid upgrade changes that format, the frame falls back to mermaid's own size (`tests/e2e/message-rendering.test.ts` would show it). Where external images are blocked a diagram is shown as its source.
- Formulas are clipped to their box (`app/globals.css`).
- `/chat?query=` and `/chat?prefill=` only fill the composer; nothing is sent from the address.
- Response headers for all pages are in `lib/http/security-headers.ts`. There is no `X-Frame-Options`, because Yandex Webvisor replays pages in a frame: `frame-ancestors` lists who may. The policy skips `/api/v1/blob-front/*` (the store sends its own), and the integration callback keeps `no-referrer`.
