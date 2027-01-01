import { randomUUID } from "node:crypto";

import {
  type BrowserContext,
  devices,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { encryptOverrides } from "flags";

import {
  PLAN_CODE_PREFIX,
  removeAccount,
  seedAccount,
  signIn,
} from "./helpers/billing-seed";

const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const PAGE_PATH = "/app";

const ANDROID_USER_AGENT = devices["Pixel 7"].userAgent;

const VARIANTS = [
  {
    name: "a computer",
    userAgent: devices["Desktop Chrome"].userAgent,
    heading: "Установите GIPITI на Android",
    text: "Наведите камеру",
  },
  {
    name: "an Android phone",
    userAgent: ANDROID_USER_AGENT,
    heading: "Установите GIPITI на Android",
    text: "Скачайте файл",
  },
  {
    name: "an iPhone",
    userAgent: devices["iPhone 14"].userAgent,
    heading: "Приложение для iPhone готовим",
    text: "Есть телефон на Android?",
  },
  {
    name: "the browser inside Telegram",
    userAgent: `${ANDROID_USER_AGENT} Telegram-Android/11.4.2`,
    heading: "Установите GIPITI на Android",
    text: "Лучше открыть в браузере",
  },
];

const setFlag = async (
  context: BrowserContext,
  isEnabled: boolean,
  baseUrl: string
): Promise<void> => {
  const value = await encryptOverrides(
    { isAppPageEnabled: isEnabled },
    process.env.FLAGS_SECRET
  );
  await context.addCookies([
    { name: FLAG_COOKIE_NAME, value, url: new URL("/", baseUrl).href },
  ]);
};

/** The file of the sample does not exist: the browser is given a stand-in. */
const serveStandInFile = async (page: Page): Promise<void> => {
  await page.route("**/app/android", (route) =>
    route.fulfill({
      body: "apk",
      contentType: "application/vnd.android.package-archive",
      headers: {
        "content-disposition": 'attachment; filename="gipiti-1.0.0.apk"',
      },
    })
  );
};

test.describe("The page of the Android app with the flag off", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await setFlag(context, false, baseURL as string);
  });

  test("is 404, with its downloads", async ({ page }) => {
    for (const path of [PAGE_PATH, "/app/android", "/app/android-32"]) {
      const response = await page.request.get(path, { maxRedirects: 0 });

      expect(response.status(), path).toBe(404);
    }
  });

  test("has no link in the account", async ({ page, context, baseURL }) => {
    const runToken = randomUUID().slice(0, 8);
    const email = `e2e-billing-app-${runToken}@example.com`;

    try {
      await seedAccount({ email, subscriptionPoolMinor: 0, topupPoolMinor: 0 });
      await signIn(page, email);
      await setFlag(context, false, baseURL as string);
      await page.goto("/account");

      await expect(page.getByRole("link", { name: "Помощь" })).toBeVisible();
      await expect(page.locator(`a[href="${PAGE_PATH}"]`)).toHaveCount(0);
    } finally {
      await removeAccount(email, `${PLAN_CODE_PREFIX}${runToken}`);
    }
  });
});

// The server runs with the sample release (`playwright.config.ts`).
test.describe("The page of the Android app with the flag on", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await setFlag(context, true, baseURL as string);
  });

  for (const { name, userAgent, heading, text } of VARIANTS) {
    test(`shows its own page to ${name}`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ userAgent });
      await setFlag(context, true, baseURL as string);
      const page = await context.newPage();

      await page.goto(PAGE_PATH);

      await expect(
        page.getByRole("heading", { level: 1, name: heading })
      ).toBeVisible();
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      await context.close();
    });
  }

  test("redirects to the file without keeping the answer", async ({ page }) => {
    const response = await page.request.head("/app/android-32", {
      maxRedirects: 0,
    });

    expect(response.status()).toBe(302);
    expect(response.headers().location).toContain(
      "gipiti-1.0.0-armv7.apk?download=1"
    );
    expect(response.headers()["cache-control"]).toBe("no-store");
  });

  test.describe("on an Android phone", () => {
    test.use({
      userAgent: ANDROID_USER_AGENT,
      viewport: { width: 393, height: 852 },
    });

    test("says the file is downloading, and offers it again", async ({
      page,
    }) => {
      await serveStandInFile(page);
      await page.goto(PAGE_PATH);
      const firstDownload = page.waitForEvent("download");

      // Waits for hydration: the click before it would only download.
      await page.waitForLoadState("networkidle");
      // On the page before there is anything to say, or it is not announced.
      const liveRegion = page.locator("main output");
      await expect(liveRegion).toBeAttached();
      await expect(liveRegion).toBeEmpty();
      await page.getByRole("link", { name: "Скачать для Android" }).click();
      await firstDownload;

      await expect(liveRegion).toContainText("Файл скачивается");
      await expect(liveRegion).toBeFocused();
      const secondDownload = page.waitForEvent("download");
      await page.getByRole("link", { name: "Скачать ещё раз" }).click();
      expect((await secondDownload).suggestedFilename()).toBe(
        "gipiti-1.0.0.apk"
      );
    });

    test("shows the update to a visitor from the app", async ({ page }) => {
      await page.goto(`${PAGE_PATH}?from=app`);

      await expect(
        page.getByRole("heading", {
          level: 1,
          name: "Новая версия GIPITI 1.0.0",
        })
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Скачать обновление" })
      ).toBeVisible();
    });
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("has the link, the steps and the checksums", async ({ page }) => {
      await page.goto(PAGE_PATH);

      await expect(
        page.getByRole("link", { name: "Скачать файл на компьютер" })
      ).toHaveAttribute("href", "/app/android");
      await expect(page.getByText("Разрешите установку")).toBeVisible();
      await page.getByText("Как проверить, что файл настоящий?").click();
      await expect(page.locator("code")).toHaveCount(2);
    });
  });
});
