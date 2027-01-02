import { expect, type Page, test } from "@playwright/test";
import messages from "@/messages/ru.json" with { type: "json" };
import { signIn } from "./helpers/billing-seed";
import {
  giveConsent,
  PREFERENCES_ROUTE,
  readBannerClosedAt,
  readConsent,
  removeReader,
  seedReader,
  seedVerificationCode,
  setLettersFlag,
  shoot,
  VERIFICATION_CODE,
} from "./helpers/email-seed";

const { verify, banner, account: accountTexts } = messages.emailPreferences;
const SUBSCRIBE_NAME = /Присылать на/;
const BANNER_TEST_ID = "email-consent-banner";
const INPUT_TEST_ID = "multimodal-input";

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

const confirmAddress = async (page: Page): Promise<void> => {
  const reader = await seedReader({ isEmailVerified: false, hasState: false });
  userId = reader.userId;
  await signIn(page, reader.email);
  // The dev server compiles the route on its first request, which can take
  // longer than the success screen waits for the checkbox.
  await page.request.get("/api/v1/me/email-preferences");
  await seedVerificationCode(userId);
  await page.goto("/subscription/verify-email");
  for (const [index, digit] of [...VERIFICATION_CODE].entries()) {
    await page.getByLabel(`Цифра ${index + 1}`).fill(digit);
  }
  await expect(
    page.getByRole("heading", { name: "Почта подтверждена" })
  ).toBeVisible();
};

const checkbox = (page: Page) =>
  page.getByRole("checkbox", { name: verify.label });

test.describe("checkbox after the confirmation", () => {
  test("is empty, saves a consent and takes it back", async ({ page }) => {
    await confirmAddress(page);
    await expect(checkbox(page)).not.toBeChecked();
    await shoot(page, "verify-empty");

    await checkbox(page).check({ force: true });
    await expect(page.getByText(verify.saved)).toBeVisible();
    expect(await readConsent(userId)).toEqual({
      isGranted: true,
      source: "verify_page",
    });
    await shoot(page, "verify-saved");

    await checkbox(page).uncheck({ force: true });
    await expect(page.getByText(verify.saved)).toBeHidden();
    await expect
      .poll(() => readConsent(userId))
      .toEqual({ isGranted: false, source: "verify_page" });
  });

  test("goes back and says so when saving failed", async ({ page }) => {
    await failWrites(page);
    await confirmAddress(page);

    await checkbox(page).check({ force: true });

    await expect(page.getByText(verify.saveFailed)).toBeVisible();
    await expect(checkbox(page)).not.toBeChecked();
    await shoot(page, "verify-error");
  });

  test("is not there with the flag off", async ({ page, baseURL }) => {
    await setLettersFlag(page, false, baseURL as string);

    await confirmAddress(page);

    await expect(page.getByText("Бонус за почту")).toBeVisible();
    await expect(checkbox(page)).toHaveCount(0);
    await shoot(page, "verify-flag-off");
  });
});

const openNewChat = async (page: Page): Promise<void> => {
  const reader = await seedReader();
  userId = reader.userId;
  await signIn(page, reader.email);
};

test.describe("banner of a new chat", () => {
  test("asks, saves the answer and stays until closed", async ({ page }) => {
    await openNewChat(page);
    const question = page.getByTestId(BANNER_TEST_ID);
    await expect(question).toContainText(banner.title);
    await shoot(page, "banner-question");

    await question.getByRole("button", { name: SUBSCRIBE_NAME }).click();

    await expect(question).toContainText("Будем присылать на");
    await expect(question).toContainText(banner.doneNote);
    await shoot(page, "banner-done");
    expect(await readConsent(userId)).toEqual({
      isGranted: true,
      source: "chat_banner",
    });
    await question.getByRole("button", { name: banner.close }).click();
    await expect(question).toHaveCount(0);
  });

  test("says when saving failed and offers to repeat", async ({ page }) => {
    await failWrites(page);
    await openNewChat(page);
    const question = page.getByTestId(BANNER_TEST_ID);

    await question.getByRole("button", { name: SUBSCRIBE_NAME }).click();

    await expect(question.getByRole("alert")).toHaveText(banner.errorTitle);
    await shoot(page, "banner-error");
    await page.unroute(PREFERENCES_ROUTE);
    await question.getByRole("button", { name: banner.retry }).click();
    await expect(question).toContainText("Будем присылать на");
  });

  test("is closed for good", async ({ page }) => {
    await openNewChat(page);
    const question = page.getByTestId(BANNER_TEST_ID);

    await question.getByRole("button", { name: banner.close }).click();

    await expect(question).toHaveCount(0);
    await expect.poll(() => readBannerClosedAt(userId)).not.toBeNull();
    const read = page.waitForResponse(PREFERENCES_ROUTE);
    await page.reload();
    await read;
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
    await expect(question).toHaveCount(0);
  });

  test("does not stand in a project's new chat", async ({ page }) => {
    await openNewChat(page);
    await expect(page.getByTestId(BANNER_TEST_ID)).toBeVisible();
    const created = await page.request.post("/api/v1/projects", {
      headers: { "sec-fetch-site": "same-origin" },
      data: { name: "Письма" },
    });
    const { id } = (await created.json()) as { id: string };

    await page.goto(`/chat?project=${id}`);

    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId(BANNER_TEST_ID)).toHaveCount(0);
  });

  test("does not stand with the flag off", async ({ page, baseURL }) => {
    await setLettersFlag(page, false, baseURL as string);
    await openNewChat(page);

    const read = page.waitForResponse(PREFERENCES_ROUTE);
    await page.reload();
    await read;

    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
    await expect(page.getByTestId(BANNER_TEST_ID)).toHaveCount(0);
  });
});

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
