import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import { signInAttempt, user, userIdentity } from "@/server/db/schema";
import { hashToken } from "@/server/modules/auth/reset-token";
import {
  answerNextSignIn,
  createDoubleProfile,
} from "../sign-in-double/helpers";
import {
  PLAN_CODE_PREFIX,
  removeAccount,
  seedAccount,
  signIn,
  sweepStaleLeftovers,
  withDatabase,
} from "./helpers/billing-seed";

const SECURITY_PATH = "/account/security";
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const NEW_PASSWORD = "NewPassword456!";
const CODE = "135790";
const CLEAN_URL_REGEX = /\/account\/security$/;
const SECURITY_PATH_REGEX = /\/account\/security/;
const LOGIN_URL_REGEX = /\/login/;
const CHAT_URL_REGEX = /\/chat/;
const START_HREF = "/api/sign-in/yandex/start?purpose=link";
const WIDTHS = [
  { name: "phone", viewport: { width: 375, height: 812 } },
  { name: "desktop", viewport: { width: 1280, height: 900 } },
] as const;

const setFlags = async (page: Page, isOn: boolean): Promise<void> => {
  const value = await encryptOverrides(
    { isYandexSignInEnabled: isOn, isVkSignInEnabled: isOn },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

const openSecurity = async (
  page: Page,
  email: string,
  { isOn = true }: { isOn?: boolean } = {}
): Promise<void> => {
  await signIn(page, email);
  await setFlags(page, isOn);
  await page.goto(SECURITY_PATH);
  await expect(
    page.getByRole("heading", { name: "Вход и данные" })
  ).toBeVisible();
};

const connectYandex = async (
  userId: string,
  providerUserId: string = randomUUID()
): Promise<void> => {
  await withDatabase(async (db) => {
    await db.insert(userIdentity).values({
      userId,
      provider: "yandex",
      providerUserId,
      email: `yandex-${providerUserId}@example.com`,
    });
  });
};

/** Only after signing in: the account then has no password to sign in with. */
const dropPassword = async (userId: string): Promise<void> => {
  await withDatabase(async (db) => {
    await db.update(user).set({ password: null }).where(eq(user.id, userId));
  });
};

/**
 * Reloads and waits for the page's own read of the methods, so that the page
 * answers presses and a later change of the data is not in its list.
 */
const reloadMethods = async (page: Page): Promise<void> => {
  const read = page.waitForResponse("**/api/v1/me/sign-in-methods");
  await page.reload();
  await (await read).finished();
};

const countIdentities = async (userId: string): Promise<number> =>
  await withDatabase(async (db) => {
    const rows = await db
      .select()
      .from(userIdentity)
      .where(eq(userIdentity.userId, userId));

    return rows.length;
  });

/**
 * A local run has no mail, so the request for the letter is answered here and
 * the attempt it would have made is written with a known code.
 */
const stubLetter = async (
  page: Page,
  userId: string,
  email: string
): Promise<void> => {
  await page.route(
    "**/api/v1/me/sign-in-methods/password-code",
    async (route) => {
      await withDatabase(async (db) => {
        const [account] = await db
          .select({ tokenVersion: user.tokenVersion })
          .from(user)
          .where(eq(user.id, userId));
        await db.insert(signInAttempt).values({
          purpose: "set_password",
          userId,
          accountTokenVersion: account.tokenVersion,
          email,
          codeHash: hashToken(CODE),
          codeExpiresAt: new Date(Date.now() + 30 * 60_000),
          codesSent: 1,
          expiresAt: new Date(Date.now() + 30 * 60_000),
        });
      });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ resendInSeconds: 60 }),
      });
    }
  );
};

const typeCode = async (page: Page, code: string): Promise<void> => {
  await page.getByRole("textbox", { name: "Цифра 1" }).click();
  for (const [index, digit] of [...code].entries()) {
    await page.getByRole("textbox", { name: `Цифра ${index + 1}` }).fill(digit);
  }
};

for (const { name, viewport } of WIDTHS) {
  test.describe(`Sign-in methods, ${name}`, () => {
    let email = "";
    let otherEmail = "";
    let planCode = "";

    test.beforeAll(async () => {
      await sweepStaleLeftovers();
    });

    test.beforeEach(async ({ page }) => {
      const runToken = randomUUID().slice(0, 8);
      email = `e2e-billing-methods-${runToken}@example.com`;
      otherEmail = `e2e-billing-methods-other-${runToken}@example.com`;
      planCode = `${PLAN_CODE_PREFIX}${runToken}`;
      await page.setViewportSize(viewport);
    });

    test.afterEach(async () => {
      await removeAccount(email, planCode);
      await removeAccount(otherEmail, planCode);
    });

    const seed = async (address: string = email) =>
      await seedAccount({
        email: address,
        subscriptionPoolMinor: 0,
        topupPoolMinor: 1000,
      });

    test("with the flags off the screen has no methods", async ({ page }) => {
      await seed();
      await openSecurity(page, email, { isOn: false });

      await expect(
        page.getByRole("heading", { name: "Вход", exact: true })
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Сменить пароль" })
      ).toBeVisible();
      await expect(page.getByText("Способы входа")).toHaveCount(0);
      await expect(page.getByText("Яндекс ID")).toHaveCount(0);
    });

    test("connects a service and disconnects it again", async ({ page }) => {
      const { userId } = await seed();
      await openSecurity(page, email);
      const connect = page.getByRole("link", { name: "Подключить: Яндекс ID" });
      await expect(connect).toHaveAttribute("href", START_HREF);
      await answerNextSignIn(page.context(), {
        outcome: "approve",
        profile: createDoubleProfile(),
      });

      await connect.click();

      await expect(page.getByRole("status")).toContainText(
        "Яндекс ID подключён"
      );
      await expect(page).toHaveURL(CLEAN_URL_REGEX);
      expect(await countIdentities(userId)).toBe(1);

      await reloadMethods(page);
      await page
        .getByRole("button", { name: "Выйти на всех устройствах" })
        .click();
      const logout = page.getByRole("alertdialog");
      await expect(logout).toContainText("Яндекс ID останется подключённым");
      await logout.getByRole("button", { name: "Отмена" }).click();

      const disconnect = page.getByRole("button", {
        name: "Отключить: Яндекс ID",
      });
      await disconnect.click();
      const dialog = page.getByRole(
        name === "phone" ? "dialog" : "alertdialog"
      );
      await expect(dialog).toContainText("Останется пароль.");
      await dialog.getByRole("button", { name: "Отмена" }).click();
      await expect(dialog).toBeHidden();
      await expect(disconnect).toBeFocused();

      await disconnect.click();
      await dialog.getByRole("button", { name: "Отключить" }).click();

      await expect(dialog).toBeHidden();
      await expect(connect).toBeFocused();
      expect(await countIdentities(userId)).toBe(0);
    });

    test("back and a refresh keep the parameters of a return away", async ({
      page,
    }) => {
      await seed();
      await openSecurity(page, email);
      await answerNextSignIn(page.context(), {
        outcome: "approve",
        profile: createDoubleProfile(),
      });
      await page.getByRole("link", { name: "Подключить: Яндекс ID" }).click();
      await expect(page.getByTestId("return-notice")).toBeVisible();
      await expect(page).toHaveURL(CLEAN_URL_REGEX);

      // A server read of the page again, which follows the router's address.
      await page.getByRole("button", { name: "Удалить все чаты" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Удалить все" })
        .click();
      await expect(page.getByText("Все чаты успешно удалены")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect(page).toHaveURL(CLEAN_URL_REGEX);

      const away =
        name === "phone"
          ? page.locator('[data-testid="account-content"] header a')
          : page.getByRole("navigation").getByRole("link", { name: "Расходы" });
      await away.click();
      await expect(page).not.toHaveURL(SECURITY_PATH_REGEX);
      await page.goBack();

      await expect(page).toHaveURL(CLEAN_URL_REGEX);
      await expect(
        page.getByRole("heading", { name: "Вход и данные" })
      ).toBeVisible();
    });

    test("a service of another account is refused", async ({ page }) => {
      const profile = createDoubleProfile();
      const other = await seed(otherEmail);
      await connectYandex(other.userId, profile.id);
      const { userId } = await seed();
      await openSecurity(page, email);
      await answerNextSignIn(page.context(), { outcome: "approve", profile });

      await page.getByRole("link", { name: "Подключить: Яндекс ID" }).click();

      await expect(page.getByRole("alert").first()).toContainText(
        "Этот Яндекс ID подключён к другому аккаунту GIPITI"
      );
      await expect(page).toHaveURL(CLEAN_URL_REGEX);
      expect(await countIdentities(userId)).toBe(0);
    });

    test("a cancelled connection says so", async ({ page }) => {
      await seed();
      await openSecurity(page, email);
      await answerNextSignIn(page.context(), { outcome: "cancel" });

      await page.getByRole("link", { name: "Подключить: VK ID" }).click();

      await expect(page.getByRole("alert").first()).toContainText(
        "VK ID не подключён"
      );
      await expect(page).toHaveURL(CLEAN_URL_REGEX);
    });

    test("unknown parameters say nothing", async ({ page }) => {
      await seed();
      await openSecurity(page, email);

      await page.goto(`${SECURITY_PATH}?linked=vk`);
      await expect(page.getByText("Способы входа")).toBeVisible();
      await expect(page.getByTestId("return-notice")).toHaveCount(0);
      // An unknown code, and a code the account's state contradicts.
      for (const query of [
        "failed=boom&via=vk",
        "failed=already_connected&via=vk",
      ]) {
        await page.goto(`${SECURITY_PATH}?${query}`);
        await expect(page.getByText("Способы входа")).toBeVisible();
        await expect(page).toHaveURL(CLEAN_URL_REGEX);
        await expect(page.getByTestId("return-notice")).toHaveCount(0);
      }
    });

    test("the last way in stays, also when the list is stale", async ({
      page,
    }) => {
      const { userId } = await seed();
      await openSecurity(page, email);
      await connectYandex(userId);
      await reloadMethods(page);
      await page.getByRole("button", { name: "Отключить: Яндекс ID" }).click();
      // The password goes away behind the back of the open page. Under the
      // open dialog, so that a late read cannot disable the button first.
      await dropPassword(userId);
      await page
        .getByRole(name === "phone" ? "dialog" : "alertdialog")
        .getByRole("button", { name: "Отключить" })
        .click();

      await expect(page.getByRole("alert").first()).toContainText(
        "Яндекс ID нельзя отключить"
      );
      await expect(
        page.getByRole("button", { name: "Отключить: Яндекс ID" })
      ).toBeDisabled();
      await expect(page.getByText("единственный способ входа")).toBeVisible();
      await expect(page.getByText("Не задан")).toBeVisible();
      expect(await countIdentities(userId)).toBe(1);
    });

    test("sets the first password with the code and signs in with it", async ({
      page,
      browser,
    }) => {
      const { userId } = await seed();
      await openSecurity(page, email);
      await connectYandex(userId);
      await dropPassword(userId);
      await stubLetter(page, userId, email);
      await reloadMethods(page);

      const set = page.getByRole("button", { name: "Задать: Пароль" });
      await set.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(email);
      await expect(dialog).toContainText("Все остальные сеансы завершатся");
      await dialog.getByRole("button", { name: "Получить код" }).click();
      await expect(
        dialog.getByRole("textbox", { name: "Цифра 1" })
      ).toBeFocused();
      await expect(dialog).toContainText("Новый код можно запросить через");

      // The step and the timer outlive the closed dialog.
      await dialog.getByRole("button", { name: "Закрыть" }).click();
      await expect(set).toBeFocused();
      await set.click();

      await typeCode(page, "000000");
      await dialog
        .getByLabel("Новый пароль", { exact: true })
        .fill(NEW_PASSWORD);
      await dialog
        .getByLabel("Повторите новый пароль", { exact: true })
        .fill(NEW_PASSWORD);
      await dialog.getByRole("button", { name: "Сохранить пароль" }).click();
      await expect(dialog.getByRole("alert")).toContainText(
        "Осталось попыток: 4"
      );

      // A new code leaves the old one's error behind.
      await typeCode(page, CODE);
      await expect(dialog.getByRole("alert")).toHaveCount(0);
      await dialog.getByRole("button", { name: "Сохранить пароль" }).click();

      await expect(dialog).toBeHidden();
      await expect(page.getByText("Пароль задан")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Сменить: Пароль" })
      ).toBeFocused();
      await page.reload();
      await expect(page).toHaveURL(CLEAN_URL_REGEX);

      const otherContext = await browser.newContext();
      const otherPage = await otherContext.newPage();
      await otherPage.goto("/login");
      await otherPage.locator("#email-display").fill(email);
      await otherPage.locator("#password-display").fill(NEW_PASSWORD);
      await otherPage.locator("#password-display").press("Enter");
      await expect(otherPage).toHaveURL(CHAT_URL_REGEX);
      await expect(otherPage).not.toHaveURL(LOGIN_URL_REGEX);
      await otherContext.close();
    });
  });
}
