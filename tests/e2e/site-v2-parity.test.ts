import { expect, test } from "@playwright/test";
import { READY_SITE_PAGES } from "@/lib/experiments/ready-site-pages";
import { buildModelSlugParams } from "@/lib/marketing/models-metadata";
import { expectSiteParity, type ParityPage } from "./helpers/site-parity";

// One line per page of `READY_SITE_PAGES`.
const PARITY_PAGES: ParityPage[] = [
  // Home: a new heading and its own questions.
  {
    page: "/",
    path: "/",
    isSameHeading: false,
    ownJsonLdTypes: ["FAQPage"],
  },
  // Models: the catalog and every slug under it.
  { page: "/models", path: "/models" },
  ...buildModelSlugParams().map(({ slug }) => ({
    page: "/models/[slug]",
    path: `/models/${slug}`,
  })),
  // Blog
  { page: "/blog", path: "/blog" },
  {
    page: "/blog/[slug]",
    path: "/blog/neiroset-dlya-referatov-i-kursovyh-kak-napisat-rabotu-na-otlichno-i-proiti-antip",
  },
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
