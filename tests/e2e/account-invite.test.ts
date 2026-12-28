import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import { referral, user } from "@/server/db/schema";
import { TEST_URLS, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";
import {
  PLAN_CODE_PREFIX,
  removeAccount,
  SEED_PASSWORD,
  seedAccount,
  signIn,
  sweepStaleLeftovers,
  withDatabase,
} from "./helpers/billing-seed";

const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const PAGE_PATH = "/account/invite";
const CHAT_URL_REGEX = /\/chat/;

const setFlag = async (
  page: Page,
  isEnabled: boolean,
  baseUrl: string
): Promise<void> => {
  const value = await encryptOverrides(
    { isReferralProgramEnabled: isEnabled },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    // The root path: the API must get the same flags as the page.
    .addCookies([
      { name: FLAG_COOKIE_NAME, value, url: new URL("/", baseUrl).href },
    ]);
};

const readReferralCode = (inviterEmail: string): Promise<string> =>
  withDatabase(async (db) => {
    const [account] = await db
      .select({ code: user.referralCode })
      .from(user)
      .where(eq(user.email, inviterEmail));

    return account.code;
  });

const countInvited = (inviterEmail: string): Promise<number> =>
  withDatabase(async (db) => {
    const rows = await db
      .select({ id: referral.id })
      .from(referral)
      .innerJoin(user, eq(user.id, referral.referrerUserId))
      .where(eq(user.email, inviterEmail));

    return rows.length;
  });

let email = "";
let friendEmail = "";
let planCode = "";

test.beforeAll(async () => {
  await sweepStaleLeftovers();
});

test.beforeEach(() => {
  const runToken = randomUUID().slice(0, 8);
  email = `e2e-billing-invite-${runToken}@example.com`;
  friendEmail = `e2e-billing-invited-${runToken}@example.com`;
  planCode = `${PLAN_CODE_PREFIX}${runToken}`;
});

test.afterEach(async () => {
  await removeAccount(friendEmail, planCode);
  await removeAccount(email, planCode);
});

const openAsInviter = async (page: Page, isEnabled: boolean): Promise<void> => {
  await seedAccount({ email, subscriptionPoolMinor: 0, topupPoolMinor: 0 });
  await signIn(page, email);
  await setFlag(page, isEnabled, page.url());
};

test.describe("Account invite", () => {
  test("shows the link, the empty list and copies the link", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openAsInviter(page, true);
    const code = await readReferralCode(email);

    await page.goto(PAGE_PATH);

    const content = page.getByTestId("account-content");
    await expect(content.getByTestId("referral-link")).toContainText(
      `/i/${code}`
    );
    await expect(content).toContainText("Пока никого");
    await expect(content.getByTestId("referral-totals")).toHaveCount(0);
    await expect(page.locator(`main nav a[href="${PAGE_PATH}"]`)).toContainText(
      "по 15%"
    );

    await expect(async () => {
      await content.getByRole("button", { name: "Скопировать" }).click();
      await expect(
        content.getByRole("button", { name: "Скопировать" })
      ).toHaveText("Скопировано", { timeout: 1000 });
    }).toPass();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      `/i/${code}`
    );
  });

  test("is not there while the flag is off", async ({ page }) => {
    await openAsInviter(page, false);

    const response = await page.goto(PAGE_PATH);

    expect(response?.status()).toBe(404);
    await page.goto("/account");
    await expect(
      page.locator('main nav a[href="/account/spending"]')
    ).toBeVisible();
    await expect(page.locator(`main nav a[href="${PAGE_PATH}"]`)).toHaveCount(
      0
    );
  });

  test("a friend comes through the link and is promised the bonus", async ({
    page,
    baseURL,
  }) => {
    await seedAccount({ email, subscriptionPoolMinor: 0, topupPoolMinor: 0 });
    const code = await readReferralCode(email);
    await setFlag(page, true, String(baseURL));

    await page.goto(`/i/${code}`);
    await expect(
      page.getByRole("heading", { name: "Вас пригласили в GIPITI" })
    ).toBeVisible();
    await expect(page.locator("main")).toContainText("на балансе 1 149");
    await page.getByRole("link", { name: "Создать аккаунт" }).click();
    await page.waitForURL(`**${TEST_URLS.register}`, {
      timeout: TIMEOUTS.navigation,
    });

    const registerPage = new LoginPage(page);
    await registerPage.waitForPageLoad();
    await registerPage.fillEmail(friendEmail);
    await registerPage.fillPassword(SEED_PASSWORD);
    await page.locator("#password-display").press("Enter");
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
    expect(await countInvited(email)).toBe(1);

    await page.goto("/account");
    const dialog = page.getByRole("dialog", { name: "Пополнить баланс" });
    await expect(async () => {
      await page
        .getByRole("button", { name: "Пополнить", exact: true })
        .click();
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(dialog).toContainText("Бонус по приглашению");
    await expect(dialog).toContainText("+150");
  });

  test("sends a code nobody owns to the landing page", async ({ page }) => {
    await page.goto("/i/0000000000");

    await expect(page).toHaveURL(new URL("/", page.url()).href);
  });
});
