import { expect, test } from "@playwright/test";
import { TEST_URLS, TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;

const PATHS = [
  "/legal/offer",
  "/legal/privacy",
  "/legal/requisites",
  "/legal/support",
];
const WIDTHS = [360, 390, 820, 1440];

test.describe("The new legal pages", () => {
  for (const path of PATHS) {
    test(`${path} fits every width`, async ({ page }) => {
      await page.goto(`${path}?landing=new`);
      await expect(page.locator('[data-site="v2"]')).toHaveCount(1);

      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        );

        expect(overflow, `${width}px`).toBe(0);
      }
      await expect(page.locator('nav a[aria-current="page"]')).toHaveAttribute(
        "href",
        path
      );
    });
  }

  test("an anchor opens its section", async ({ page }) => {
    await page.goto("/legal/offer?landing=new#referral");

    await expect(page.locator("details#referral")).toHaveAttribute("open", "");
  });

  test("the table of contents opens a closed section again", async ({
    page,
  }) => {
    await page.goto("/legal/offer?landing=new");
    const section = page.locator("details#payment");
    const link = page.locator('a[href="#payment"]');

    await link.click();
    await expect(section).toHaveAttribute("open", "");
    await section.locator("summary").click();
    await expect(section).not.toHaveAttribute("open", "");
    await link.click();

    await expect(section).toHaveAttribute("open", "");
  });

  test("print shows the whole document without header and footer", async ({
    page,
  }) => {
    await page.goto("/legal/privacy?landing=new");
    const closed = page.locator("main details:not([open])");
    await expect(closed).not.toHaveCount(0);
    // The button appears once the effects ran, the print listener among them:
    // an event sent before hydration is lost.
    await expect(
      page.getByRole("button", { name: "Открыть всё" })
    ).toBeVisible();

    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));

    await expect(closed).toHaveCount(0);
    await expect(page.locator('header[data-section="header"]')).toBeHidden();
    await expect(page.locator('footer[data-section="footer"]')).toBeHidden();

    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));

    await expect(closed).not.toHaveCount(0);
  });

  test("support keeps the way back to the chat", async ({ page }) => {
    await page.goto("/legal/support?landing=new");

    await expect(page.getByRole("link", { name: "Назад" })).toHaveAttribute(
      "href",
      "/chat"
    );
  });

  test("works the same for a signed-in visitor", async ({ page }) => {
    await page.goto(TEST_URLS.login);
    const loginPage = new LoginPage(page);
    await loginPage.waitForPageLoad();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    for (const path of PATHS) {
      await page.goto(`${path}?landing=new`);

      await expect(page).toHaveURL(path);
      await expect(page.locator('[data-site="v2"]')).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
    await page.getByRole("link", { name: "Назад" }).click();

    await expect(page).toHaveURL(CHAT_URL_REGEX);
    expect(errors).toEqual([]);
  });
});
