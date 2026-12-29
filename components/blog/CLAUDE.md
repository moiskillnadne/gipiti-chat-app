# Blog

- Articles (`content/blog/*.md`, written by an external author) are rendered on the server by `markdown/` (unified and Shiki, not Streamdown); the author preview (`/blog/preview`) runs the same renderer in the browser. Change both views through `markdown/`.
- The HTML an article may contain is `ARTICLE_HTML_SCHEMA` (`components/elements/message-html-schema.ts`); addresses are checked in `markdown/url-rules.ts`: images, videos and posters only from this site, links to it, to `https://` addresses and to mail.
- Math and Mermaid are not supported: a diagram shows as a code block, `$$` as text.
- Body images under `public/images/blog/` are served through `next/image` with their real size (`lib/blog/image-size.ts`), and `next.config.ts` ships that folder with `/blog/[slug]`.
- Blog client components must not import `lib/i18n/translate` (it pulls in the whole dictionary) or `lib/blog/schema` (zod). Categories are in `lib/blog/categories.ts`.
- The new public site's blog (the A/B test) is `components/site-v2/blog/` and `app/(site-v2)/site-v2/blog/`. It shares the renderer: it asks for the light code theme and heading ids (`codeTheme`, `hasHeadingIds`), and styles every Markdown element in `article-body.module.css`, so a new element needs a style there too. Metadata of both versions is `lib/blog/metadata.ts`.
