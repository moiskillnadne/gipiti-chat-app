import { expect, type Page, test } from "@playwright/test";
import {
  EDITION_NOTICE,
  EDITION_NOTICE_COOKIE,
  isEditionNoticeDue,
} from "@/lib/legal/edition-notice";
import messages from "@/messages/ru.json" with { type: "json" };
import { signIn } from "./helpers/billing-seed";
import {
  PHONE_VIEWPORT,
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

const { verify, banner } = messages.emailPreferences;
const SUBSCRIBE_NAME = /Присылать на/;
const BANNER_TEST_ID = "email-consent-banner";
const INPUT_TEST_ID = "multimodal-input";

const EDITION_CLOSED_COOKIE = {
  name: EDITION_NOTICE_COOKIE,
  value: EDITION_NOTICE.id,
  domain: "localhost",
  path: "/",
  expires: -1,
  httpOnly: false,
  secure: false,
  sameSite: "Lax" as const,
};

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
    await expect(question.getByText("Будем присылать на")).toBeFocused();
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
    await expect(question.getByRole("alert")).toBeFocused();
    await shoot(page, "banner-error");
    await page.unroute(PREFERENCES_ROUTE);
    await question.getByRole("button", { name: banner.retry }).click();
    await expect(question.getByText("Будем присылать на")).toBeFocused();
  });

  test("is closed for good", async ({ page }) => {
    await openNewChat(page);
    const question = page.getByTestId(BANNER_TEST_ID);

    await question.getByRole("button", { name: banner.close }).click();

    await expect(question).toHaveCount(0);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeFocused();
    await expect.poll(() => readBannerClosedAt(userId)).not.toBeNull();
    const read = page.waitForResponse(PREFERENCES_ROUTE);
    await page.reload();
    await read;
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
    await expect(question).toHaveCount(0);
  });

  test("leaves the focus alone on touch", async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: PHONE_VIEWPORT,
      hasTouch: true,
      isMobile: true,
      storageState: {
        cookies: [EDITION_CLOSED_COOKIE],
        origins: [],
      },
    });
    const page = await context.newPage();
    await setLettersFlag(page, true, baseURL as string);
    await openNewChat(page);
    const question = page.getByTestId(BANNER_TEST_ID);

    await question.getByRole("button", { name: banner.close }).click();

    await expect(question).toHaveCount(0);
    await expect(page.getByTestId(INPUT_TEST_ID)).not.toBeFocused();
    await context.close();
  });

  test("waits for the next chat after the edition notice is closed", async ({
    page,
    context,
  }) => {
    test.skip(
      !isEditionNoticeDue(undefined, new Date()),
      "the edition's month is over"
    );
    await context.clearCookies({ name: EDITION_NOTICE_COOKIE });
    const read = page.waitForResponse(PREFERENCES_ROUTE);
    await openNewChat(page);
    await read;
    const notice = page.getByRole("complementary").filter({
      has: page.getByRole("button", { name: "Закрыть" }),
    });

    await notice.getByRole("button", { name: "Закрыть" }).click();
    await page.getByTestId(INPUT_TEST_ID).pressSequentially("Привет");

    await expect(page.getByTestId(BANNER_TEST_ID)).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId(BANNER_TEST_ID)).toBeVisible();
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
