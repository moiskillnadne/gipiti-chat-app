---
date: 2026-12-11
status: done
branch: feat/blog-seo
session: f85cb7e5-b091-4292-9069-e88c09f09adb
---

# Blog SEO fixes: related posts, update date, share image, structured data

## Context

Agreed in chat on 11.12.2026 after a check of the blog pages (code, live HTML of four published
posts, Google Search Console for 12.09-10.12.2026). The basics are fine: the whole text is in the
static HTML, canonical, `index, follow`, one H1, Article JSON-LD, the sitemap gives the update
date. The gaps:

- Posts barely link to each other (0-2 links; the best post links to none) while they rank at
  positions 10-37.
- The page shows only the publication date, though all seven older posts were updated on
  28.11.2026. No `<time>` element.
- A post without a cover has no `og:image` at all (the seven API guides); `/blog` has none either.
- `/blog` has the H1 "Что нового у нас" and no structured data.
- Articles have no breadcrumb markup; the cover image, the largest element of the first screen,
  loads lazily.

New titles and descriptions for the posts went to the owner as a list; he approved it on
11.12.2026 and it is change 7 below.

## What changes

1. **Related posts.** `lib/blog/related-posts.ts`: a pure `pickRelatedPosts(current, all, limit)`
   that ranks the other published posts by shared tags, then same category, then newest, and
   returns up to 3. `components/blog/related-posts.tsx` renders them under the article as text
   links (category, title, reading time), no cover. Strings in `messages/ru.json`
   (`blog.article.related*`), styles in `app/(marketing)/blog/article.css`.
2. **Update date.** `components/blog/article-view.tsx`: dates as `<time dateTime>`; when
   `updated` is set and differs from `date`, the byline also shows "Обновлено <date>". The label
   comes in as a prop (the preview tool passes it too).
3. **Share image.** `app/(marketing)/blog/[slug]/page.tsx` and `app/(marketing)/blog/page.tsx`:
   `DEFAULT_OG_IMAGE` (`lib/seo/open-graph.ts`) when there is no cover; the same fallback as
   `image` of the Article JSON-LD. Both pages also list `siteName` and `locale` (a page-level
   `openGraph` drops the root ones), and `/blog` sets its own `twitter` card so it stops
   inheriting the home page's card title (added after review).
4. **Structured data.** `lib/blog/json-ld.ts` builds the Article object (moved out of the page),
   a `BreadcrumbList` for an article (Главная, Блог when the index is on, the article) and a
   `Blog` object with the posts for `/blog`. Rendered with `toJsonLdString`.
5. **`/blog` heading.** `blog.hero.title` / `titleAccent`: "Блог о нейросетях" + "в России".
   The markdown view of `/blog` follows if it reads the same strings.
6. **Cover loading.** `components/blog/blog-image.tsx` takes an optional flag that makes the
   image load eagerly with high priority; the article cover and the featured card of `/blog` set
   it.
7. **Titles and descriptions (added after the owner's approval).** Seven titles shortened to at
   most 69 characters with the " | GIPITI" suffix, and five descriptions rewritten to about 150
   characters so the offer is not cut off in search results. Frontmatter only, except the link
   text in two posts that quoted an old title. The `updated` dates are left as they were.

## Order of work

One PR against `main` from `feat/blog-seo`: the pure helpers with tests, then the components and
pages, then the strings and styles.

## Risks

- The related block is rendered on a static page: it must come from the same cached post list as
  the page, with no extra file reads per post.
- `ArticleView` is shared with the author preview tool, so a new prop must be passed there too.
- `next/image` in the installed version may have replaced `priority` with another prop; read the
  installed types.
- A page-level `openGraph` replaces the root one, so the fallback image must be listed
  explicitly.

## Out of scope

Tag pages, in-text links inside the posts, covers for the API guides,
a "related" section in the markdown view.

## Verification

- `pnpm check`.
- Unit tests: `pickRelatedPosts` (ranking, limit, never the current post, fewer posts than the
  limit) and the JSON-LD builders (fallback image, breadcrumbs with the index on and off, the
  `Blog` object).
- In the browser on the dev server, at 1280 px and 375 px: an older post shows both dates and
  three related links; an API guide has `og:image` and a `BreadcrumbList`; `/blog` has the new
  H1, `og:image` and the `Blog` object; no console errors, no horizontal overflow.
