import { expect, type Page } from "@playwright/test";

export type ParityPage = {
  /** The entry of `READY_SITE_PAGES` this covers. */
  page: string;
  /** A real address of it. */
  path: string;
  /** False when the new page words its `h1` differently on purpose. */
  isSameHeading?: boolean;
  /** `@type`s of JSON-LD whose content differs on purpose. */
  ownJsonLdTypes?: string[];
};

type SeoSnapshot = {
  title: string;
  description: string | null;
  canonical: string | null;
  robots: string | null;
  openGraph: Record<string, string | null>;
  heading: string;
  jsonLd: unknown[];
};

const WHITESPACE = /\s+/g;

type JsonLd = { "@type"?: string };

const readSeo = async (page: Page): Promise<SeoSnapshot> => {
  // Some old pages add their JSON-LD from a script, after hydration.
  await page.waitForLoadState("networkidle");
  const snapshot = await page.evaluate(() => ({
    title: document.title,
    description:
      document
        .querySelector('meta[name="description"]')
        ?.getAttribute("content") ?? null,
    canonical:
      document.querySelector('link[rel="canonical"]')?.getAttribute("href") ??
      null,
    robots:
      document.querySelector('meta[name="robots"]')?.getAttribute("content") ??
      null,
    openGraph: Object.fromEntries(
      ["title", "description", "url", "type", "site_name", "image"].map(
        (property) => [
          property,
          document
            .querySelector(`meta[property="og:${property}"]`)
            ?.getAttribute("content") ?? null,
        ]
      )
    ),
    heading: document.querySelector("h1")?.textContent ?? "",
    jsonLd: [
      ...document.querySelectorAll('script[type="application/ld+json"]'),
    ].map((script) => script.textContent ?? ""),
  }));

  return {
    ...snapshot,
    heading: snapshot.heading.replace(WHITESPACE, " ").trim(),
    // By type: the order the two pages print them in does not matter.
    jsonLd: snapshot.jsonLd
      .map((text): JsonLd => JSON.parse(text))
      .sort((left, right) =>
        String(left["@type"]).localeCompare(String(right["@type"]))
      ),
  };
};

const withoutOwn = (jsonLd: unknown[], ownTypes: string[]): unknown[] =>
  jsonLd.map((entry) => {
    const type = (entry as JsonLd)["@type"];
    return type && ownTypes.includes(type) ? { "@type": type } : entry;
  });

/**
 * A search engine must not be able to tell the two versions of a page apart by
 * what it indexes or shares: title, description, canonical, robots, Open Graph,
 * heading and JSON-LD.
 */
export const expectSiteParity = async (
  page: Page,
  { path, isSameHeading = true, ownJsonLdTypes = [] }: ParityPage
): Promise<void> => {
  await page.goto(`${path}?landing=old`);
  await expect(page.locator('[data-site="v2"]')).toHaveCount(0);
  const old = await readSeo(page);
  await page.goto(`${path}?landing=new`);
  await expect(page.locator('[data-site="v2"]')).toHaveCount(1);
  const fresh = await readSeo(page);

  expect(fresh.title).toBe(old.title);
  expect(fresh.description).toBe(old.description);
  expect(fresh.canonical).toBe(old.canonical);
  expect(fresh.robots).toBe(old.robots);
  expect(fresh.openGraph).toEqual(old.openGraph);
  expect(fresh.heading).not.toBe("");
  if (isSameHeading) {
    expect(fresh.heading).toBe(old.heading);
  }
  expect(withoutOwn(fresh.jsonLd, ownJsonLdTypes)).toEqual(
    withoutOwn(old.jsonLd, ownJsonLdTypes)
  );
};
