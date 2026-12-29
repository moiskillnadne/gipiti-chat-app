import { expect, test } from "@playwright/test";
import { READY_SITE_PAGES } from "@/lib/experiments/ready-site-pages";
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
  // Models
  // Blog
  // Developers
  { page: "/developers", path: "/developers" },
  { page: "/developers/docs", path: "/developers/docs" },
  // Legal
  { page: "/legal/offer", path: "/legal/offer" },
  { page: "/legal/privacy", path: "/legal/privacy" },
  { page: "/legal/requisites", path: "/legal/requisites" },
  { page: "/legal/support", path: "/legal/support" },
  // Auth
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
