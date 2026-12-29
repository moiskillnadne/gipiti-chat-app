/**
 * Sign-in and sign-up post server actions to their own address, which
 * `proxy.ts` answers with either version of the page. These run the forms under
 * a preview of the new site, and with everything the proxy goes by saying "old"
 * at the time of the post: the preview gone, the remembered split "old", and a
 * flag that cannot be read locally. The submitted form still says which version
 * it is.
 */
import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { user } from "@/server/db/schema";
import { TEST_URLS, TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const WRONG_PASSWORD = "not-the-password-1A!";
const registeredEmails: string[] = [];

// Not a headless browser's: the proxy asks no flag for those.
test.use({
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
});

const actionPosts = (page: Page): string[] => {
  const statuses: string[] = [];
  page.on("response", (response) => {
    if (response.request().headers()["next-action"]) {
      statuses.push(`${new URL(response.url()).pathname} ${response.status()}`);
    }
  });
  return statuses;
};

/** Another tab, or a failed read, now says "old" for this browser. */
const turnOld = async (page: Page): Promise<void> => {
  await page.context().clearCookies({ name: "gipiti_landing" });
  await page.context().addCookies(
    ["gipiti_site_split", "gipiti_form_version"].map((name) => ({
      name,
      value: "old",
      url: page.url(),
    }))
  );
};

test.describe("Forms under the public site test", () => {
  test.afterAll(async () => {
    const connectionString = process.env.POSTGRES_URL;
    if (!connectionString) {
      return;
    }
    const client = postgres(connectionString);
    try {
      for (const email of registeredEmails) {
        await drizzle(client).delete(user).where(eq(user.email, email));
      }
    } finally {
      await client.end();
    }
  });

  for (const isChanged of [false, true]) {
    const when = isChanged ? "after the split turned old" : "in a preview";

    test(`signs in ${when}`, async ({ page }) => {
      const posts = actionPosts(page);
      await page.goto(`${TEST_URLS.login}?landing=new`);
      const loginPage = new LoginPage(page);
      await loginPage.waitForPageLoad();
      if (isChanged) {
        await turnOld(page);
      }

      await loginPage.login(TEST_USER.email, TEST_USER.password);

      await page.waitForURL(CHAT_URL_REGEX, {
        timeout: TIMEOUTS.formSubmission,
      });
      expect(posts).toContain("/login 200");
    });

    test(`signs up ${when}`, async ({ page }) => {
      const email = `site-v2-${isChanged}-${Date.now()}@example.com`;
      registeredEmails.push(email);
      await page.goto(`${TEST_URLS.register}?landing=new`);
      const registerPage = new LoginPage(page);
      await registerPage.waitForPageLoad();
      if (isChanged) {
        await turnOld(page);
      }

      await registerPage.fillEmail(email);
      await registerPage.fillPassword(TEST_USER.password);
      // Not a click: the list of password requirements moves the button.
      await page.locator("#password-display").press("Enter");

      await page.waitForURL(CHAT_URL_REGEX, {
        timeout: TIMEOUTS.formSubmission,
      });
    });
  }

  test("answers a wrong password after the split turned old", async ({
    page,
  }) => {
    const posts = actionPosts(page);
    await page.goto(`${TEST_URLS.login}?landing=new`);
    const loginPage = new LoginPage(page);
    await loginPage.waitForPageLoad();
    await turnOld(page);

    await loginPage.login(TEST_USER.email, WRONG_PASSWORD);

    await expect.poll(() => posts).toContain("/login 200");
    await expect(page).toHaveURL(TEST_URLS.login);
  });
});
