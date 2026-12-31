import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import { READY_SITE_PAGES } from "@/lib/experiments/ready-site-pages";
import { buildModelSlugParams } from "@/lib/marketing/models-metadata";
import { expectSiteParity, type ParityPage } from "./helpers/site-parity";

const BLOG_DIR = "content/blog";
const FRONTMATTER_SLUG = /^slug:\s*["']?([a-z0-9-]+)/m;
const DRAFT = /^published:\s*false/m;

/** The articles the site shows, read as `lib/blog/posts.ts` names them. */
const publishedSlugs = (): string[] =>
  readdirSync(BLOG_DIR)
    .filter((name) => name.endsWith(".md"))
    .flatMap((name) => {
      const text = readFileSync(join(BLOG_DIR, name), "utf8");
      const slug = FRONTMATTER_SLUG.exec(text)?.[1] ?? name.slice(0, -3);

      return DRAFT.test(text) ? [] : [slug];
    });

// One line per page of `READY_SITE_PAGES`.
const PARITY_PAGES: ParityPage[] = [
  // Home: a new heading and its own questions.
  {
    page: "/",
    path: "/",
    isSameHeading: false,
    ownJsonLdTypes: ["FAQPage"],
    oldLateJsonLdIds: ["json-ld", "site-json-ld", "faq-json-ld"],
  },
  // Models: the catalog and every slug under it.
  { page: "/models", path: "/models" },
  ...buildModelSlugParams().map(({ slug }) => ({
    page: "/models/[slug]",
    path: `/models/${slug}`,
  })),
  // Blog
  { page: "/blog", path: "/blog" },
  ...publishedSlugs().map((slug) => ({
    page: "/blog/[slug]",
    path: `/blog/${slug}`,
  })),
  // Developers
  { page: "/developers", path: "/developers" },
  { page: "/developers/docs", path: "/developers/docs" },
  // Legal
  { page: "/legal/offer", path: "/legal/offer" },
  { page: "/legal/privacy", path: "/legal/privacy" },
  { page: "/legal/requisites", path: "/legal/requisites" },
  { page: "/legal/support", path: "/legal/support" },
  // Auth
  // Auth: the old pages head their forms with an `h3` and have no `h1`.
  { page: "/login", path: "/login", isSameHeading: false },
  // With nothing to finish both answer with `/login`; the screens themselves
  // are covered by `external-sign-in.test.ts`.
  { page: "/login/confirm", path: "/login/confirm", isSameHeading: false },
  { page: "/login/email", path: "/login/email", isSameHeading: false },
  { page: "/register", path: "/register", isSameHeading: false },
  {
    page: "/forgot-password",
    path: "/forgot-password",
    isSameHeading: false,
  },
  { page: "/reset-password", path: "/reset-password", isSameHeading: false },
];

test.describe("The two versions of a public page", () => {
  test("every ready page is compared", () => {
    const compared = new Set(PARITY_PAGES.map((entry) => entry.page));

    expect([...compared].sort()).toEqual([...READY_SITE_PAGES].sort());
  });

  for (const entry of PARITY_PAGES) {
    test(`${entry.path} reads the same to a search engine`, async ({
      page,
    }) => {
      await expectSiteParity(page, entry);
    });
  }
});
