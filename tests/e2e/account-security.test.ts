import { randomUUID } from "node:crypto";

import {
  request as apiRequest,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import { apiKey, chat } from "@/server/db/schema";
import {
  PLAN_CODE_PREFIX,
  removeAccount,
  SEED_PASSWORD,
  seedAccount,
  signIn,
  sweepStaleLeftovers,
  withDatabase,
} from "./helpers/billing-seed";

const SECURITY_PATH = "/account/security";
const SECURITY_URL_REGEX = /\/account\/security$/;
const LOGIN_URL_REGEX = /\/login/;
const CHAT_URL_REGEX = /\/chat/;
const VERIFY_URL_REGEX = /\/subscription\/verify-email/;
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const NEW_PASSWORD = "NewPassword456!";
const PHONE = { width: 375, height: 812 };
const CHAT_COUNT = 3;

const enableFlags = async (page: Page): Promise<void> => {
  const value = await encryptOverrides(
    { isApiKeysEnabled: true },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

const openSecurity = async (page: Page, email: string): Promise<void> => {
  await signIn(page, email);
  await enableFlags(page);
  await page.goto(SECURITY_PATH);
  await expect(
    page.getByRole("heading", { name: "Вход и данные" })
  ).toBeVisible();
};

const submitLogin = async (
  page: Page,
  email: string,
  password: string
): Promise<void> => {
  await page.goto("/login");
  await page.locator("#email-display").fill(email);
  await page.locator("#password-display").fill(password);
  await page.locator("#password-display").press("Enter");
};

const openPasswordDialog = async (page: Page) => {
  await page.getByRole("button", { name: "Сменить пароль" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  return dialog;
};

const fillPasswords = async (
  page: Page,
  current: string,
  next: string,
  repeat: string = next
): Promise<void> => {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Текущий пароль", { exact: true }).fill(current);
  await dialog.getByLabel("Новый пароль", { exact: true }).fill(next);
  await dialog
    .getByLabel("Повторите новый пароль", { exact: true })
    .fill(repeat);
  await dialog.getByRole("button", { name: "Сменить пароль" }).click();
};

/** Signed in still: the page loads and was not sent to the login. */
const expectSignedIn = async (page: Page): Promise<void> => {
  await page.reload();
  await expect(page).toHaveURL(SECURITY_URL_REGEX);
  await expect(
    page.getByRole("heading", { name: "Вход и данные" })
  ).toBeVisible();
};

type LateRequest = {
  description: string;
  path: string;
  /** When the server handles the request; its answer always arrives last. */
  handled: "before the change" | "after the change";
};

/**
 * Requests that left with the cookie of before a password change and are
 * answered after the browser got its new one.
 */
const LATE_REQUESTS: LateRequest[] = [
  {
    description: "a session read the server handled after the change",
    path: "/api/auth/session",
    handled: "after the change",
  },
  {
    description: "a session read the server handled before the change",
    path: "/api/auth/session",
    handled: "before the change",
  },
  {
    description: "a page request the server handled after the change",
    path: "/account",
    handled: "after the change",
  },
];

test.describe("Account security", () => {
  let email = "";
  let planCode = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
  });

  test.beforeEach(async ({ page }) => {
    const runToken = randomUUID().slice(0, 8);
    email = `e2e-billing-sec-${runToken}@example.com`;
    planCode = `${PLAN_CODE_PREFIX}${runToken}`;
    await page.setViewportSize(PHONE);
  });

  test.afterEach(async () => {
    await removeAccount(email, planCode);
  });

  const seed = async (isEmailVerified = true) =>
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 1000,
      isEmailVerified,
    });

  test("shows the verified address and the documents", async ({ page }) => {
    await seed();
    await openSecurity(page, email);

    const content = page.getByRole("main").getByTestId("account-content");
    await expect(content).toContainText(email);
    await expect(content).toContainText(
      "API-ключи, если они есть, будут отозваны"
    );
    await expect(content.getByText("Подтверждена")).toBeAttached();
    await expect(content.getByRole("link", { name: "Оферта" })).toHaveAttribute(
      "href",
      "/legal/offer"
    );
    await expect(
      content.getByRole("link", { name: "Политика конфиденциальности" })
    ).toHaveAttribute("href", "/legal/privacy");
  });

  test("an unverified address says so and starts the confirmation", async ({
    page,
  }) => {
    await seed(false);
    await openSecurity(page, email);

    const row = page
      .getByTestId("account-content")
      .getByRole("button", { name: "Почта" });
    await expect(row).toContainText("Не подтверждена");
    await expect(row).toContainText(email);
    await row.click();
    // With no mail service in a local run the send fails with a toast.
    await expect
      .poll(async () => {
        const isOnVerifyPage = VERIFY_URL_REGEX.test(page.url());
        const toasts = await page.locator("[data-sonner-toast]").count();

        return isOnVerifyPage || toasts > 0;
      })
      .toBe(true);
  });

  test("a wrong current password is an error at the field", async ({
    page,
  }) => {
    await seed();
    await openSecurity(page, email);
    const dialog = await openPasswordDialog(page);

    await fillPasswords(page, "Wrong-password-1!", NEW_PASSWORD);

    await expect(dialog).toContainText("Неверный текущий пароль");
    await expect(
      dialog.getByLabel("Текущий пароль", { exact: true })
    ).toBeFocused();
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await expect(
      page.getByRole("button", { name: "Сменить пароль" })
    ).toBeFocused();
    await expectSignedIn(page);
  });

  test("a weak new password is refused before sending", async ({ page }) => {
    await seed();
    await openSecurity(page, email);
    const dialog = await openPasswordDialog(page);
    let requestCount = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/v1/auth/password/change")) {
        requestCount += 1;
      }
    });

    await fillPasswords(page, SEED_PASSWORD, "password");

    await expect(dialog.getByRole("alert")).toContainText(
      "Одна заглавная буква"
    );
    expect(requestCount).toBe(0);
  });

  test("changes the password and stays signed in", async ({
    page,
    browser,
  }) => {
    await seed();
    await openSecurity(page, email);
    const dialog = await openPasswordDialog(page);

    await fillPasswords(page, SEED_PASSWORD, NEW_PASSWORD);

    await expect(page.getByText("Пароль изменён")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Сменить пароль" })
    ).toBeFocused();
    await expectSignedIn(page);

    // A context of its own: a request still in flight on this page would set
    // its cookie again after clearing.
    const otherContext = await browser.newContext();
    const otherPage = await otherContext.newPage();
    await submitLogin(otherPage, email, SEED_PASSWORD);
    await expect(otherPage.getByTestId("form-error")).toBeVisible();
    await expect(otherPage).toHaveURL(LOGIN_URL_REGEX);
    await submitLogin(otherPage, email, NEW_PASSWORD);
    await expect(otherPage).toHaveURL(CHAT_URL_REGEX);
    await otherContext.close();
  });

  for (const { description, path, handled } of LATE_REQUESTS) {
    test(`stays signed in when ${description} is answered last`, async ({
      page,
      baseURL,
    }) => {
      await seed();
      await openSecurity(page, email);
      // The page's own reads must be over, or one of them could be the last.
      await page.waitForLoadState("networkidle");
      const oldCookies = await page.context().cookies();
      const cookie = oldCookies
        .map(({ name, value }) => `${name}=${value}`)
        .join("; ");
      // A cookie jar of its own, so that only the late answer reaches the page.
      const server = await apiRequest.newContext({ baseURL });
      const handleRequest = async () =>
        await server.get(path, { headers: { cookie }, maxRedirects: 0 });
      const earlyAnswer =
        handled === "before the change" ? await handleRequest() : null;
      const { promise: change, resolve: markChanged } =
        Promise.withResolvers<void>();
      const lateUrl = `${path}?late`;
      await page.route(`**${lateUrl}`, async (route) => {
        await change;
        await route.fulfill({
          response: earlyAnswer ?? (await handleRequest()),
        });
      });
      const lateAnswer = page.evaluate(async (url) => {
        await fetch(url, { redirect: "manual" });
      }, lateUrl);

      await openPasswordDialog(page);
      await fillPasswords(page, SEED_PASSWORD, NEW_PASSWORD);
      await expect(page.getByText("Пароль изменён")).toBeVisible();
      markChanged();
      await lateAnswer;

      await expectSignedIn(page);
      // The session of before the change has ended all the same.
      const refusal = await server.get(SECURITY_PATH, {
        headers: { cookie },
        maxRedirects: 0,
      });
      expect(refusal.headers().location).toMatch(LOGIN_URL_REGEX);
      await server.dispose();
    });
  }

  test("logs out everywhere and revokes the API keys", async ({
    page,
    browser,
  }) => {
    const { userId } = await seed();
    await withDatabase(async (db) => {
      await db.insert(apiKey).values({
        userId,
        name: "E2E key",
        keyHash: randomUUID().replaceAll("-", "").repeat(2),
        keyPrefix: "sk-gipiti-abcd",
        keyLast4: "wxyz",
      });
    });
    const otherContext = await browser.newContext();
    const otherPage = await otherContext.newPage();
    await openSecurity(otherPage, email);
    await openSecurity(page, email);

    await page
      .getByRole("button", { name: "Выйти на всех устройствах" })
      .click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("API-ключи, если они есть");
    await dialog.getByRole("button", { name: "Выйти везде" }).click();

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
    await page.goto("/account");
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
    await otherPage.goto(SECURITY_PATH);
    await expect(otherPage).toHaveURL(LOGIN_URL_REGEX);
    await otherContext.close();

    const [key] = await withDatabase(
      async (db) =>
        await db.select().from(apiKey).where(eq(apiKey.userId, userId))
    );
    expect(key.revokedAt).not.toBeNull();
    expect(key.revokedReason).toBe("logout_all");
  });

  test("a failed logout everywhere keeps the session", async ({ page }) => {
    await seed();
    await openSecurity(page, email);
    await page.route("**/api/v1/auth/logout-all", (route) =>
      route.abort("failed")
    );

    await page
      .getByRole("button", { name: "Выйти на всех устройствах" })
      .click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Выйти везде" }).click();

    await expect(dialog.getByRole("alert")).toBeVisible();
    await dialog.getByRole("button", { name: "Отмена" }).click();
    await expectSignedIn(page);
  });

  test("a 401 from logout everywhere still signs out here", async ({
    page,
  }) => {
    await seed();
    await openSecurity(page, email);
    // The sessions really end, as they have when this 401 happens: with a live
    // cookie a session read still in flight could set it again after sign-out.
    await page.route("**/api/v1/auth/logout-all", async (route) => {
      await route.fetch();
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          defined: true,
          code: "UNAUTHORIZED",
          status: 401,
          message: "Authentication failed.",
          data: { reason: "session_revoked" },
        }),
      });
    });

    await page
      .getByRole("button", { name: "Выйти на всех устройствах" })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Выйти везде" })
      .click();

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
    await page.goto("/account");
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });

  test("a lost answer to a password change is not called a failure", async ({
    page,
  }) => {
    await seed();
    await openSecurity(page, email);
    const dialog = await openPasswordDialog(page);
    // The server changes the password; the browser never hears of it.
    await page.route(
      "**/api/v1/auth/password/change",
      async (route) => {
        await route.fetch();
        await route.abort("failed");
      },
      { times: 1 }
    );

    await fillPasswords(page, SEED_PASSWORD, NEW_PASSWORD);
    await expect(dialog).toContainText("Не удалось узнать результат");
    await dialog.getByRole("button", { name: "Сменить пароль" }).click();

    await expect(dialog).toContainText("Возможно, пароль уже изменён. Войдите");
    await dialog.getByRole("button", { name: "Войти" }).click();
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });

  test("deletes all chats and stays on the page", async ({ page }) => {
    const { userId } = await seed();
    await withDatabase(async (db) => {
      await db.insert(chat).values(
        Array.from({ length: CHAT_COUNT }, (_, index) => ({
          id: randomUUID(),
          title: `E2E chat ${index}`,
          userId,
          createdAt: new Date(),
        }))
      );
    });
    await openSecurity(page, email);

    await page.getByRole("button", { name: "Удалить все чаты" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Удалить все чаты?");
    await dialog.getByRole("button", { name: "Удалить все" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText("Все чаты успешно удалены")).toBeVisible();
    await expect(page).toHaveURL(SECURITY_URL_REGEX);
    const rows = await withDatabase(
      async (db) => await db.select().from(chat).where(eq(chat.userId, userId))
    );
    expect(rows).toHaveLength(0);
  });

  test("a session read answered after the sign-out does not sign back in", async ({
    page,
  }) => {
    await seed();
    await openSecurity(page, email);
    // The page's own first read must be over: until then «Выйти» only asks to
    // wait. A slow page starts it late, so an idle network alone proves nothing.
    const firstRead = page.waitForResponse("**/api/auth/session");
    await page.reload();
    await (await firstRead).finished();
    await page.waitForLoadState("networkidle");

    // The first read reaches the server while signed in, and its answer is held
    // until the sign-out has been answered. It sets the session cookie, as the
    // read that renews a cookie over a day old does.
    const cookies = await page.context().cookies();
    const session = cookies.find(({ name }) => name.includes("session-token"));
    if (!session) {
      throw new Error("The signed-in page has no session cookie");
    }
    const renewal = `${session.name}=${session.value}; Path=/; HttpOnly; SameSite=Lax`;
    let deliverStaleRead: (() => Promise<void>) | null = null;
    const { promise: delivery, resolve: staleReadDelivered } =
      Promise.withResolvers<void>();
    let hasHeldRead = false;
    await page.route("**/api/auth/session", async (route) => {
      if (hasHeldRead) {
        await delivery;
        await route.continue();
        return;
      }
      hasHeldRead = true;
      const response = await route.fetch();
      deliverStaleRead = async () => {
        await route.fulfill({
          response,
          headers: { ...response.headers(), "set-cookie": renewal },
        });
        staleReadDelivered();
      };
    });
    await page.route("**/api/auth/signout", async (route) => {
      await route.fulfill({ response: await route.fetch() });
      // Once: a repeated sign-out finds nothing left to deliver.
      const deliver = deliverStaleRead;
      deliverStaleRead = null;
      await deliver?.();
    });

    // What a return to the tab does: the session is read again.
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange"))
    );
    await expect.poll(() => deliverStaleRead !== null).toBe(true);
    await page.getByRole("button", { name: "Выйти", exact: true }).click();

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
    await page.goto("/account");
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });

  test("signs out", async ({ page }) => {
    await seed();
    await openSecurity(page, email);

    // Until the page has read the session, a press only asks to try again.
    await expect(async () => {
      await page.getByRole("button", { name: "Выйти", exact: true }).click();
      await expect(page).toHaveURL(LOGIN_URL_REGEX, { timeout: 5000 });
    }).toPass();
    await page.goto("/account");
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });
});
