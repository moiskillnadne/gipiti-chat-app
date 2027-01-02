import { expect, type Page, test } from "@playwright/test";
import messages from "@/messages/ru.json" with { type: "json" };
import { signIn } from "./helpers/billing-seed";
import {
  giveConsent,
  PREFERENCES_ROUTE,
  readConsent,
  removeReader,
  seedReader,
  setLettersFlag,
  shoot,
} from "./helpers/email-seed";

const { account: accountTexts } = messages.emailPreferences;

let userId = "";

test.beforeEach(async ({ page, baseURL }) => {
  await setLettersFlag(page, true, baseURL as string);
});

test.afterEach(async () => {
  if (userId) {
    await removeReader(userId);
    userId = "";
  }
});

const failWrites = (page: Page): Promise<unknown> =>
  page.route(PREFERENCES_ROUTE, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 500, body: "{}" })
      : route.fallback()
  );

const openSecurity = async (
  page: Page,
  options: { isEmailVerified?: boolean; isSubscribed?: boolean } = {}
): Promise<void> => {
  const reader = await seedReader({
    isEmailVerified: options.isEmailVerified,
  });
  userId = reader.userId;
  if (options.isSubscribed) {
    await giveConsent(reader);
  }
  await signIn(page, reader.email);
  await page.goto("/account/security");
};

const lettersSwitch = (page: Page) =>
  page.getByRole("switch", { name: accountTexts.row });

test.describe("switch in the account", () => {
  test("turns the letters on and off", async ({ page }) => {
    await openSecurity(page);
    await expect(lettersSwitch(page)).not.toBeChecked();
    await expect(page.getByText(accountTexts.noteOff)).toBeVisible();
    await lettersSwitch(page).scrollIntoViewIfNeeded();
    await shoot(page, "account-off");

    await lettersSwitch(page).click();

    await expect(lettersSwitch(page)).toBeChecked();
    await expect(page.getByText(accountTexts.noteOff)).toBeHidden();
    await expect
      .poll(() => readConsent(userId))
      .toEqual({ isGranted: true, source: "account" });
    await shoot(page, "account-on");
    await lettersSwitch(page).click();
    await expect
      .poll(() => readConsent(userId))
      .toEqual({ isGranted: false, source: "account" });
  });

  test("goes back when it could not be turned off", async ({ page }) => {
    await failWrites(page);
    await openSecurity(page, { isSubscribed: true });

    await lettersSwitch(page).click();

    await expect(page.getByText(accountTexts.disableFailed)).toBeVisible();
    await expect(lettersSwitch(page)).toBeChecked();
    await lettersSwitch(page).scrollIntoViewIfNeeded();
    await shoot(page, "account-error");
  });

  test("is shut until the address is confirmed", async ({ page }) => {
    await openSecurity(page, { isEmailVerified: false });

    await expect(lettersSwitch(page)).toBeDisabled();
    await expect(
      page.getByText(accountTexts.descriptionUnverified)
    ).toBeVisible();
    await lettersSwitch(page).scrollIntoViewIfNeeded();
    await shoot(page, "account-unverified");
  });

  test("is not there with the flag off", async ({ page, baseURL }) => {
    await setLettersFlag(page, false, baseURL as string);
    await openSecurity(page);

    await expect(page.getByText("Удалить все чаты")).toBeVisible();
    await expect(lettersSwitch(page)).toHaveCount(0);
  });
});
