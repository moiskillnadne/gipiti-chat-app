/**
 * Sign-in and sign-up post server actions to their own address, which
 * `proxy.ts` answers with either version of the page. `site-v2-auth.test.ts`
 * runs the forms in each version; here the version the browser is in changes
 * between the page's load and its post: by its cookies, or by another tab. The
 * submitted form still says which version it is.
 */
import { expect, type Page, test } from "@playwright/test";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { user } from "@/server/db/schema";
import { TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

type Version = "old" | "new";

const CHAT_URL = /\/chat/;
const registeredEmails: string[] = [];

// Not a headless browser's: the proxy asks no flag for those.
test.use({
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
});

const expectVersion = async (page: Page, version: Version): Promise<void> => {
  await expect(page.locator('[data-site="v2"]')).toHaveCount(
    version === "new" ? 1 : 0
  );
};

const open = async (
  page: Page,
  path: string,
  version: Version
): Promise<void> => {
  await page.goto(`${path}?landing=${version}`);
  await expectVersion(page, version);
  await new LoginPage(page).waitForPageLoad();
};

/** Everything the proxy goes by now says the other version. */
const changeCookies = async (page: Page, other: Version): Promise<void> => {
  await page
    .context()
    .addCookies(
      ["gipiti_landing", "gipiti_site_split", "gipiti_form_version"].map(
        (name) => ({ name, value: other, url: page.url() })
      )
    );
};

const openSecondTab = async (page: Page, other: Version): Promise<void> => {
  const tab = await page.context().newPage();
  await open(tab, "/login", other);
  await tab.close();
};

const submit = {
  "/login": async (page: Page): Promise<void> => {
    await new LoginPage(page).login(TEST_USER.email, TEST_USER.password);
  },
  "/register": async (page: Page): Promise<void> => {
    const email = `site-v2-forms-${crypto.randomUUID()}@example.com`;
    registeredEmails.push(email);
    await page.locator("#email-display").fill(email);
    await page.locator("#password-display").fill(TEST_USER.password);
    // Not a click: the list of password requirements moves the button.
    await page.locator("#password-display").press("Enter");
  },
};

test.afterAll(async () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString || registeredEmails.length === 0) {
    return;
  }
  const client = postgres(connectionString);
  try {
    await drizzle(client)
      .delete(user)
      .where(inArray(user.email, registeredEmails));
  } finally {
    await client.end();
  }
});

const changes = [
  { name: "its cookies changed", change: changeCookies },
  { name: "a second tab changed the version", change: openSecondTab },
] as const;

for (const [version, other] of [
  ["new", "old"],
  ["old", "new"],
] as const) {
  test.describe(`A form of the ${version} page`, () => {
    for (const path of ["/login", "/register"] as const) {
      for (const { name, change } of changes) {
        test(`${path} succeeds after ${name}`, async ({ page }) => {
          await open(page, path, version);
          await change(page, other);

          await submit[path](page);

          await page.waitForURL(CHAT_URL, {
            timeout: TIMEOUTS.formSubmission,
          });
        });
      }
    }
  });
}
