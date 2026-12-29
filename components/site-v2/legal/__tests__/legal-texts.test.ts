import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import OldOfferPage from "@/app/(legal)/legal/offer/page";
import OldPrivacyPage from "@/app/(legal)/legal/privacy/page";
import OldRequisitesPage from "@/app/(legal)/legal/requisites/page";

import { OfferDocument } from "../offer-document";
import { PrivacyDocument } from "../privacy-document";
import { RequisitesView } from "../requisites-view";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  usePathname: (): string => "/",
  useRouter: (): Record<string, never> => ({}),
}));

type AsyncPage = () => Promise<Parameters<typeof renderToStaticMarkup>[0]>;

const MAIN = /<main>(.*)<\/main>/s;
/** The tabs and the table of contents are not part of a document. */
const NAVIGATION = /<nav\b.*?<\/nav>/gs;
const ICON = /<svg\b.*?<\/svg>/gs;
const COMMENT = /<!--.*?-->/gs;
/** Elements that only style a part of a line. */
const INLINE_TAG = /<\/?(?:a|span)\b[^>]*>/g;
const TAG = /<[^>]+>/g;
const LINK = /<a\b[^>]*?href="([^"]*)"/g;

const render = async (page: AsyncPage): Promise<string> =>
  renderToStaticMarkup(await page());

const toContent = (markup: string): string =>
  (markup.match(MAIN)?.[1] ?? markup).replace(NAVIGATION, "");

/** The text of every block of the document, in its order. */
const readTexts = (markup: string): string[] =>
  toContent(markup)
    .replace(ICON, "")
    .replace(COMMENT, "")
    .replace(INLINE_TAG, "")
    .split(TAG)
    .map((text) => text.trim())
    .filter(Boolean);

const readLinks = (markup: string): string[] =>
  [...toContent(markup).matchAll(LINK)].map(([, href]) => href);

const PAGES: [string, AsyncPage, AsyncPage][] = [
  ["offer", OldOfferPage, OfferDocument],
  ["privacy", OldPrivacyPage, PrivacyDocument],
  ["requisites", OldRequisitesPage, RequisitesView],
];

describe.each(PAGES)("the two versions of %s", (_name, oldPage, newPage) => {
  it("read the same, block by block, with the same links", async () => {
    // Arrange
    const oldMarkup = await render(oldPage);

    // Act
    const newMarkup = await render(newPage);

    // Assert
    expect(readTexts(oldMarkup).length).toBeGreaterThan(10);
    expect(readTexts(newMarkup)).toEqual(readTexts(oldMarkup));
    expect(readLinks(newMarkup)).toEqual(readLinks(oldMarkup));
  });
});
