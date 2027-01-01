import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import sitemap from "@/app/sitemap";
import { serverMessages } from "@/lib/i18n/server-dictionary";

import { ACCOUNT_DELETION_SECTIONS } from "../_lib/account-deletion-sections";
import AccountDeletionPage from "../page";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/blog/posts", () => ({
  getSitemapEntries: async (): Promise<never[]> => [],
}));

const { sections } = (
  serverMessages as unknown as {
    accountDeletion: { sections: Record<string, Record<string, string>> };
  }
).accountDeletion;

describe("account deletion page", () => {
  it("lists every message of its sections", () => {
    // Arrange
    const listed = ACCOUNT_DELETION_SECTIONS.map(({ id, keys }) => [
      id,
      new Set(["title", ...keys]),
    ]);

    // Act
    const written = Object.entries(sections).map(([id, texts]) => [
      id,
      new Set(Object.keys(texts)),
    ]);

    // Assert
    expect(Object.fromEntries(written)).toEqual(Object.fromEntries(listed));
  });

  it("shows the support address and the links to the legal texts", async () => {
    // Act
    const markup = renderToStaticMarkup(await AccountDeletionPage());

    // Assert
    expect(markup).toContain('href="mailto:support@gipiti.ru"');
    expect(markup).toContain('href="/legal/privacy"');
    expect(markup).toContain('href="/legal/offer"');
  });

  it("is in the sitemap", async () => {
    // Act
    const entries = await sitemap();

    // Assert
    expect(entries.map(({ url }) => url)).toContain(
      "https://gipiti.ru/account-deletion"
    );
  });
});
