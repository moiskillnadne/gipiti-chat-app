import { expect, test } from "@playwright/test";

const VERSIONS = [
  { version: "old", newSiteMarkers: 0 },
  { version: "new", newSiteMarkers: 1 },
];

test.describe("The link to the app's page in the public footers", () => {
  for (const { version, newSiteMarkers } of VERSIONS) {
    test(`is once on the ${version} home page, in the footer`, async ({
      page,
    }) => {
      await page.goto(`/?landing=${version}`);
      await expect(page.locator('[data-site="v2"]')).toHaveCount(
        newSiteMarkers
      );

      const footerLink = page
        .locator('footer[data-section="footer"]')
        .getByRole("link", { name: "Приложение" });

      await expect(footerLink).toHaveCount(1);
      await expect(footerLink).toHaveAttribute("href", "/app");
      // No menu or header has it.
      await expect(page.locator('a[href="/app"]')).toHaveCount(1);
    });
  }
});
